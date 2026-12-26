import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { Category } from '@estante/shared';
import { CATEGORY_LABELS } from '../../constants/labels';
import { Button, Dialog, useToast } from '../../ui';
import { saveWorkCategories } from './categories-feedback';
import styles from './work-categories-dialog.module.css';

export interface WorkCategoriesDialogProps {
  open: boolean;
  onClose: () => void;
  workId: string;
  workTitle: string;
  categories: readonly Category[];
  selectedIds: readonly string[];
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

export function WorkCategoriesDialog({
  open,
  onClose,
  workId,
  workTitle,
  categories,
  selectedIds,
}: WorkCategoriesDialogProps): ReactElement {
  const toast = useToast();
  const nextSessionKey = open ? workId : null;
  const [sessionKey, setSessionKey] = useState<string | null>(nextSessionKey);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set(selectedIds));
  const [saving, setSaving] = useState(false);
  const mountedRef = useRef(true);
  const openRef = useRef(open);
  const workIdRef = useRef(workId);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    openRef.current = open;
    workIdRef.current = workId;
  }, [open, workId]);

  if (sessionKey !== nextSessionKey) {
    setSessionKey(nextSessionKey);
    if (open) {
      setCheckedIds(new Set(selectedIds));
      setSaving(false);
    }
  }

  function toggleCategory(categoryId: string): void {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) {
        next.delete(categoryId);
      } else {
        next.add(categoryId);
      }
      return next;
    });
  }

  function handleSave(): void {
    if (saving) return;

    const previousIds = categories
      .filter((category) => selectedIds.includes(category.id))
      .map((category) => category.id);
    const nextIds = categories
      .filter((category) => checkedIds.has(category.id))
      .map((category) => category.id);

    if (sameIds(nextIds, previousIds)) {
      onClose();
      return;
    }

    saveWorkCategories({
      workId,
      nextIds,
      previousIds,
      toast,
      onStart: () => {
        if (mountedRef.current) setSaving(true);
      },
      onSuccess: () => {
        if (mountedRef.current && openRef.current && workIdRef.current === workId) onClose();
      },
      onFinally: () => {
        if (mountedRef.current) setSaving(false);
      },
    });
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={CATEGORY_LABELS.workDialogTitle}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            {CATEGORY_LABELS.cancel}
          </Button>
          <Button
            variant="primary"
            onClick={handleSave}
            busy={saving}
            disabled={!saving && categories.length === 0}
          >
            {CATEGORY_LABELS.save}
          </Button>
        </>
      }
    >
      <div className={styles.container}>
        <p className={styles.workTitle}>{workTitle}</p>
        {categories.length === 0 ? (
          <p className={styles.empty}>{CATEGORY_LABELS.empty}</p>
        ) : (
          <div className={styles.list}>
            {categories.map((category) => (
              <label key={category.id} className={styles.option}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={checkedIds.has(category.id)}
                  onChange={() => toggleCategory(category.id)}
                  disabled={saving}
                />
                <span className={styles.optionName}>{category.name}</span>
              </label>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
