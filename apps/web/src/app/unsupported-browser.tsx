import type { ReactElement } from 'react';
import { UNSUPPORTED_BROWSER_LABELS } from '../constants/labels';
import { IconBook } from '../ui';
import styles from './unsupported-browser.module.css';

/** Replaces the whole app when OPFS is unavailable (private windows, unsupported browsers). */
export function UnsupportedBrowser(): ReactElement {
  return (
    <main className={styles.screen}>
      <div className={styles.content}>
        <IconBook size={48} className={styles.icon} />
        <p className={styles.message}>{UNSUPPORTED_BROWSER_LABELS.message}</p>
      </div>
    </main>
  );
}
