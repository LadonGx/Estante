import { Outlet } from 'react-router';
import type { ReactElement } from 'react';
import styles from './reader-layout.module.css';

/** Reader routes live outside AppLayout: no top bar, sidebar, bottom nav or header. */
export function ReaderLayout(): ReactElement {
  return (
    <main className={styles.reader}>
      <Outlet />
    </main>
  );
}
