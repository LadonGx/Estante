import { Link } from 'react-router';
import type { ReactElement } from 'react';
import { APP_NAME } from '../constants/labels';
import { ROUTES } from './routes';
import styles from './logo.module.css';

export function Logo(): ReactElement {
  return (
    <Link to={ROUTES.library} className={styles.logo}>
      <svg
        width={20}
        height={20}
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
        focusable="false"
        className={styles.mark}
      >
        <rect x="2" y="5" width="4" height="13" rx="1.5" className={styles.barBack} />
        <rect x="8" y="2" width="4" height="16" rx="1.5" className={styles.barMid} />
        <rect x="14" y="4" width="4" height="14" rx="1.5" className={styles.barFront} />
      </svg>
      <span>{APP_NAME}</span>
    </Link>
  );
}
