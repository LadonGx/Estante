import { Link } from 'react-router';
import type { ReactElement } from 'react';
import { BACK_TO_LIBRARY } from '../../constants/labels';
import { IconArrowLeft } from '../../ui';
import { ROUTES } from '../routes';
import { PlaceholderPage } from './placeholder-page';
import styles from './reader-page.module.css';

export function ReaderPage(): ReactElement {
  return (
    <div className={styles.page}>
      <Link to={ROUTES.library} className={styles.back}>
        <IconArrowLeft size={18} />
        {BACK_TO_LIBRARY}
      </Link>
      <PlaceholderPage title="Leitor" description="A leitura vai acontecer aqui." />
    </div>
  );
}
