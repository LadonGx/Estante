import type { ReactElement } from 'react';
import { READER_CONTROLS_LABELS, READER_CONTROLS_SHORTCUTS } from '../../../constants/labels';
import { Dialog } from '../../../ui';
import styles from './reader-shortcuts-dialog.module.css';

export interface ReaderShortcutsDialogProps {
  open: boolean;
  hasChapters: boolean;
  chaptersNoun: 'chapters' | 'volumes';
  onClose: () => void;
}

export function ReaderShortcutsDialog({
  open,
  hasChapters,
  chaptersNoun,
  onClose,
}: ReaderShortcutsDialogProps): ReactElement {
  const items = READER_CONTROLS_SHORTCUTS.filter(
    (item) => hasChapters || item.action !== 'chapters',
  );

  return (
    <Dialog open={open} onClose={onClose} title={READER_CONTROLS_LABELS.shortcutsTitle}>
      <dl className={styles.list}>
        {items.map((item) => {
          const description =
            item.action === 'chapters' && chaptersNoun === 'volumes'
              ? READER_CONTROLS_LABELS.volumes
              : item.description;

          return (
            <div key={item.keys.join('+')} className={styles.row}>
              <dt className={styles.keys}>
                {item.keys.map((keyLabel) => (
                  <kbd key={keyLabel} className={styles.kbd}>
                    {keyLabel}
                  </kbd>
                ))}
              </dt>
              <dd className={styles.description}>{description}</dd>
            </div>
          );
        })}
      </dl>
    </Dialog>
  );
}
