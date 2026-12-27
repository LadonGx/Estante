import { useId } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { CLOSE_LABEL } from '../constants/labels';
import styles from './dialog.module.css';
import { IconButton } from './icon-button';
import { IconClose } from './icons';
import { useModalDialog } from './use-modal-dialog';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function Dialog({ open, onClose, title, children, footer }: DialogProps): ReactElement {
  const { dialogRef, dialogProps } = useModalDialog(open, onClose, 'dialog');
  const titleId = useId();

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={open ? titleId : undefined}
      hidden={!open}
      {...dialogProps}
    >
      {open ? (
        <div className={styles.panel}>
          <header className={styles.header}>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            <IconButton label={CLOSE_LABEL} className={styles.close} onClick={onClose}>
              <IconClose size={18} />
            </IconButton>
          </header>
          <div className={styles.body}>{children}</div>
          {footer !== undefined && <footer className={styles.footer}>{footer}</footer>}
        </div>
      ) : null}
    </dialog>
  );
}
