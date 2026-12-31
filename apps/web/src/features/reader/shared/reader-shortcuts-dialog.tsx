import type { ReactElement } from 'react';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import { Dialog } from '../../../ui';
import styles from './reader-shortcuts-dialog.module.css';

export interface ReaderShortcut {
  keys: readonly string[];
  description: string;
}

export interface ReaderShortcutsDialogProps {
  open: boolean;
  items: readonly ReaderShortcut[];
  onClose: () => void;
}

export function ReaderShortcutsDialog({
  open,
  items,
  onClose,
}: ReaderShortcutsDialogProps): ReactElement {
  return (
    <Dialog open={open} onClose={onClose} title={READER_CONTROLS_LABELS.shortcutsTitle}>
      <dl className={styles.list}>
        {items.map((item) => (
          <div key={item.keys.join('+')} className={styles.row}>
            <dt className={styles.keys}>
              {item.keys.map((keyLabel) => (
                <kbd key={keyLabel} className={styles.kbd}>
                  {keyLabel}
                </kbd>
              ))}
            </dt>
            <dd className={styles.description}>{item.description}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
