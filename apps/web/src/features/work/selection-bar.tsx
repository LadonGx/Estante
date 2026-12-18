import type { ReactElement } from 'react';
import { FILE_LIST_LABELS } from '../../constants/labels';
import { Button } from '../../ui';
import styles from './selection-bar.module.css';

export interface SelectionBarProps {
  selectedCount: number;
  totalCount: number;
  busy: boolean;
  onMove: () => void;
  onSplit: () => void;
  onMarkRead: () => void;
  onMarkUnread: () => void;
  onDelete: () => void;
  onCancel: () => void;
}

/**
 * Sticky bulk-action bar of the file list's selection mode (spec 06 visual rules):
 * count on the left, ghost actions on the right. `Separar` is available only when
 * `1 <= selected < total`.
 */
export function SelectionBar({
  selectedCount,
  totalCount,
  busy,
  onMove,
  onSplit,
  onMarkRead,
  onMarkUnread,
  onDelete,
  onCancel,
}: SelectionBarProps): ReactElement {
  const noSelection = selectedCount === 0;
  const actionsDisabled = busy || noSelection;
  const splitDisabled = busy || selectedCount < 1 || selectedCount >= totalCount;

  return (
    <div className={styles.bar} data-testid="selection-bar">
      <p className={styles.count} aria-live="polite">
        <span className={styles.countNumber}>{selectedCount}</span>{' '}
        {FILE_LIST_LABELS.selected(selectedCount)}
      </p>

      <div className={styles.actions}>
        <Button variant="ghost" size="sm" onClick={onMove} disabled={actionsDisabled}>
          {FILE_LIST_LABELS.moveTo}
        </Button>
        <Button variant="ghost" size="sm" onClick={onSplit} disabled={splitDisabled}>
          {FILE_LIST_LABELS.split}
        </Button>
        <Button variant="ghost" size="sm" onClick={onMarkRead} disabled={actionsDisabled}>
          {FILE_LIST_LABELS.markRead}
        </Button>
        <Button variant="ghost" size="sm" onClick={onMarkUnread} disabled={actionsDisabled}>
          {FILE_LIST_LABELS.markUnread}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className={styles.dangerButton}
          onClick={onDelete}
          disabled={actionsDisabled}
        >
          {FILE_LIST_LABELS.delete}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
          {FILE_LIST_LABELS.cancel}
        </Button>
      </div>
    </div>
  );
}
