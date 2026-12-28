import { useId } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { CLOSE_LABEL } from '../constants/labels';
import { IconButton } from './icon-button';
import { IconClose } from './icons';
import styles from './sheet.module.css';
import { useModalDialog } from './use-modal-dialog';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** A cover or an icon beside the title. */
  media?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** A modal sheet that comes from the bottom of the window. */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  media,
  children,
  footer,
}: SheetProps): ReactElement {
  const { dialogRef, dialogProps } = useModalDialog(open, onClose, 'sheet');
  const titleId = useId();

  return (
    <dialog
      ref={dialogRef}
      className={styles.sheet}
      aria-labelledby={open ? titleId : undefined}
      hidden={!open}
      {...dialogProps}
    >
      {open ? (
        <div className={styles.panel}>
          <span className={styles.handle} aria-hidden="true" />
          <header className={styles.header}>
            {media !== undefined && <div className={styles.media}>{media}</div>}
            <div className={styles.heading}>
              <h2 id={titleId} className={styles.title}>
                {title}
              </h2>
              {subtitle !== undefined && subtitle !== '' && (
                <p className={styles.subtitle}>{subtitle}</p>
              )}
            </div>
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
