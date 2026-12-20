import { useEffect, useId, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { READER_LABELS } from '../../../../constants/labels';
import { IconButton, IconClose } from '../../../../ui';
import styles from './reader-sheet.module.css';

export interface ReaderSheetProps {
  title: string;
  isDesktop: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

export function ReaderSheet({
  title,
  isDesktop,
  onClose,
  children,
  footer,
}: ReaderSheetProps): ReactElement {
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    titleRef.current?.focus();

    return () => {
      if (opener && opener.isConnected) {
        opener.focus();
      }
    };
  }, []);

  const placementClass = isDesktop ? styles.side : styles.bottom;

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      data-placement={isDesktop ? 'side' : 'bottom'}
      className={`${styles.sheet} ${placementClass}`}
      onClick={(event) => event.stopPropagation()}
    >
      <header className={styles.header}>
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className={styles.title}>
          {title}
        </h2>
        <IconButton label={READER_LABELS.close} onClick={onClose}>
          <IconClose size={18} />
        </IconButton>
      </header>
      <div className={styles.body}>{children}</div>
      {footer !== undefined ? <footer className={styles.footer}>{footer}</footer> : null}
    </section>
  );
}
