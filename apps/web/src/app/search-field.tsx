import { useId } from 'react';
import type { ReactElement } from 'react';
import { SEARCH_LABEL } from '../constants/labels';
import { IconSearch } from '../ui';
import styles from './search-field.module.css';

/** Visual shell only: search behavior arrives with the library feature. */
export function SearchField({ className }: { className?: string }): ReactElement {
  const inputId = useId();
  const classes = [styles.field, className].filter(Boolean).join(' ');

  return (
    <div role="search" className={classes}>
      <label htmlFor={inputId} className="visually-hidden">
        {SEARCH_LABEL}
      </label>
      <span className={styles.icon}>
        <IconSearch size={18} />
      </span>
      <input id={inputId} type="search" className={styles.input} placeholder={SEARCH_LABEL} />
    </div>
  );
}
