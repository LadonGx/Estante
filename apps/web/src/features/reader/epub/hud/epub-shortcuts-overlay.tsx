import { useEffect, useId, useRef } from 'react';
import type { ReactElement } from 'react';
import { EPUB_SHORTCUTS, READER_LABELS } from '../../../../constants/labels';
import { IconButton, IconClose } from '../../../../ui';
import styles from './epub-shortcuts-overlay.module.css';

export interface EpubShortcutsOverlayProps {
  onClose: () => void;
}

export function EpubShortcutsOverlay({ onClose }: EpubShortcutsOverlayProps): ReactElement {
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

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      className={styles.dialog}
      onClick={(event) => event.stopPropagation()}
    >
      <header className={styles.header}>
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className={styles.title}>
          {READER_LABELS.shortcuts}
        </h2>
        <IconButton label={READER_LABELS.close} onClick={onClose}>
          <IconClose size={18} />
        </IconButton>
      </header>

      <div className={styles.body}>
        <dl className={styles.list}>
          {EPUB_SHORTCUTS.map((shortcut) => (
            <div key={shortcut.keys} className={styles.row}>
              <dt className={styles.keyCell}>
                <kbd className={styles.kbd}>{shortcut.keys}</kbd>
              </dt>
              <dd className={styles.description}>{shortcut.description}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
