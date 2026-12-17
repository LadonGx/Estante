import { useId, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactElement } from 'react';
import type { Category } from '@estante/shared';
import { CATEGORY_LABELS, CONFIRM_LABELS } from '../../constants/labels';
import {
  CategoryNameError,
  categoryRepo,
  validateCategoryName,
  type CategoryNameReason,
} from '../../data/repos';
import { Button, Dialog } from '../../ui';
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
  const createErrorId = useId();
  const renameErrorId = useId();

  const [newName, setNewName] = useState('');
  const [createError, setCreateError] = useState<CategoryNameReason | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [renameError, setRenameError] = useState<CategoryNameReason | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const deletingCategory =
    confirmDeleteId !== null
      ? (categories.find((category) => category.id === confirmDeleteId) ?? null)
      : null;

  async function handleCreate(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;

    const reason = validateCategoryName(newName, [...categories]);
    if (reason !== null) {
      setCreateError(reason);
      return;
    }

    setBusy(true);
    try {
      await categoryRepo.create(newName);
      setNewName('');
      setCreateError(null);
    } catch (error: unknown) {
      if (error instanceof CategoryNameError) {
        setCreateError(error.reason);
      } else {
        throw error;
      }
    } finally {
      setBusy(false);
    }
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

  async function submitRename(categoryId: string): Promise<void> {
    if (busy) return;

    const reason = validateCategoryName(editingName, [...categories], categoryId);
    if (reason !== null) {
      setRenameError(reason);
      return;
    }

    setBusy(true);
    try {
      await categoryRepo.rename(categoryId, editingName);
      cancelEdit();
    } catch (error: unknown) {
      if (error instanceof CategoryNameError) {
        setRenameError(error.reason);
      } else {
        throw error;
      }
    } finally {
      setBusy(false);
    }
  }

  function handleRenameSubmit(event: FormEvent<HTMLFormElement>, categoryId: string): void {
    event.preventDefault();
    void submitRename(categoryId);
  }

  function handleRenameKeyDown(event: KeyboardEvent<HTMLInputElement>, categoryId: string): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submitRename(categoryId);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelEdit();
    }
  }

  async function handleMove(fromIndex: number, toIndex: number): Promise<void> {
    if (busy || toIndex < 0 || toIndex >= categories.length) return;
    const ids = categories.map((category) => category.id);
    const [moved] = ids.splice(fromIndex, 1);
    if (moved === undefined) return;
    ids.splice(toIndex, 0, moved);

    setBusy(true);
    try {
      await categoryRepo.reorder(ids);
    } finally {
      setBusy(false);
    }
  }

  function startDelete(categoryId: string): void {
    cancelEdit();
    setConfirmDeleteId(categoryId);
  }

  async function handleConfirmDelete(categoryId: string): Promise<void> {
    if (busy) return;
    setBusy(true);
    try {
      await categoryRepo.softDelete(categoryId);
      setConfirmDeleteId(null);
    } finally {
      setBusy(false);
    }
  }

  if (deletingCategory !== null) {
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
            disabled={busy}
          >
            {CONFIRM_LABELS.cancel}
          </Button>
          <Button
            variant="primary"
            size="sm"
            className={styles.confirmDeleteButton}
            onClick={() => void handleConfirmDelete(deletingCategory.id)}
            disabled={busy}
          >
            {CONFIRM_LABELS.confirm}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <form className={styles.createForm} onSubmit={(event) => void handleCreate(event)} noValidate>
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
            disabled={busy}
          />
          <Button type="submit" variant="primary" size="sm" disabled={busy}>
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
                        disabled={busy}
                      />
                      <Button type="submit" variant="primary" size="sm" disabled={busy}>
                        {CATEGORY_LABELS.save}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={cancelEdit} disabled={busy}>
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
                        disabled={index === 0 || busy}
                        onClick={() => void handleMove(index, index - 1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className={styles.orderButton}
                        aria-label={CATEGORY_LABELS.moveDown}
                        title={CATEGORY_LABELS.moveDown}
                        disabled={index === categories.length - 1 || busy}
                        onClick={() => void handleMove(index, index + 1)}
                      >
                        ↓
                      </button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => startEdit(category)}
                        disabled={busy}
                      >
                        {CATEGORY_LABELS.rename}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className={styles.deleteButton}
                        onClick={() => startDelete(category.id)}
                        disabled={busy}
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
