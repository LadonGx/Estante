import { Link } from 'react-router';
import type { ReactElement } from 'react';
import { APP_NAME } from '../constants/labels';
import { ROUTES } from './routes';
import styles from './logo.module.css';

export function Logo(): ReactElement {
  return (
    <Link to={ROUTES.library} className={styles.logo}>
      {APP_NAME}
    </Link>
  );
}
