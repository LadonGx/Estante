import { useState } from 'react';
import type { ReactElement } from 'react';
import type { Category } from '@estante/shared';
import { CATEGORY_LABELS } from '../../constants/labels';
import { workCategoryRepo } from '../../data/repos';
import { Button, Dialog } from '../../ui';
import styles from './work-categories-dialog.module.css';

export interface WorkCategoriesDialogProps {
  open: boolean;
  onClose: () => void;
  workId: string;
  workTitle: string;
  categories: readonly Category[];
  selectedIds: readonly string[];
}

export function WorkCategoriesDialog({
  open,
  onClose,
  workId,
  workTitle,
  categories,
  selectedIds,
}: WorkCategoriesDialogProps): ReactElement {
  const nextSessionKey = open ? workId : null;
  const [sessionKey, setSessionKey] = useState<string | null>(nextSessionKey);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set(selectedIds));
  const [saving, setSaving] = useState(false);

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

  async function handleSave(): Promise<void> {
    if (saving) return;
    setSaving(true);
    try {
      const nextIds = categories
        .filter((category) => checkedIds.has(category.id))
        .map((category) => category.id);
      await workCategoryRepo.setCategoriesForWork(workId, nextIds);
      onClose();
    } finally {
      setSaving(false);
    }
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
            onClick={() => void handleSave()}
            disabled={saving || categories.length === 0}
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
