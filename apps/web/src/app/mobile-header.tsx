import type { ReactElement } from 'react';
import { Logo } from './logo';
import { SearchField } from './search-field';
import { SettingsButton } from './settings-button';
import styles from './mobile-header.module.css';

export function MobileHeader(): ReactElement {
  return (
    <header className={styles.header}>
      <Logo />
      <SearchField className={styles.search} />
      <SettingsButton />
    </header>
  );
}
