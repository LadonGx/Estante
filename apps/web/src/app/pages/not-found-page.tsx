import { Link } from 'react-router';
import type { ReactElement } from 'react';
import { NOT_FOUND_LABELS } from '../../constants/labels';
import { ROUTES } from '../routes';
import { PlaceholderPage } from './placeholder-page';
import styles from './not-found-page.module.css';

export function NotFoundPage(): ReactElement {
  return (
    <PlaceholderPage title={NOT_FOUND_LABELS.title} description={NOT_FOUND_LABELS.description}>
      <Link to={ROUTES.library} className={styles.link}>
        {NOT_FOUND_LABELS.action}
      </Link>
    </PlaceholderPage>
  );
}
