import { useId, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, ReactElement } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { SEARCH_LABEL } from '../constants/labels';
import { IconSearch } from '../ui';
import { ROUTES } from './routes';
import styles from './search-field.module.css';

interface Draft {
  /** Route the draft was typed on; it is dropped when the route changes. */
  path: string;
  value: string;
}

/**
 * Search of the persistent app shell (spec 05):
 * on the library route typing updates `q` in place (keeping `aba`); on any other route typing
 * only changes the field and Enter navigates to `/?q=<term>`.
 */
export function SearchField({ className }: { className?: string }): ReactElement {
  const inputId = useId();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const onLibrary = location.pathname === ROUTES.library;
  const [draft, setDraft] = useState<Draft>({ path: location.pathname, value: query });
  // The library field mirrors `q` (so it follows external changes); elsewhere it holds the draft
  // typed on the current route.
  const value = onLibrary || draft.path !== location.pathname ? query : draft.value;

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    const next = event.target.value;
    setDraft({ path: location.pathname, value: next });
    if (!onLibrary) {
      return;
    }

    setSearchParams(
      (previous) => {
        const params = new URLSearchParams(previous);
        if (next === '') {
          params.delete('q');
        } else {
          params.set('q', next);
        }
        return params;
      },
      { replace: true },
    );
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== 'Enter' || onLibrary) {
      return;
    }

    event.preventDefault();
    const term = value.trim();
    void navigate(term === '' ? ROUTES.library : `${ROUTES.library}?q=${encodeURIComponent(term)}`);
  }

  const classes = [styles.field, className].filter(Boolean).join(' ');

  return (
    <div role="search" className={classes}>
      <label htmlFor={inputId} className="visually-hidden">
        {SEARCH_LABEL}
      </label>
      <span className={styles.icon}>
        <IconSearch size={18} />
      </span>
      <input
        id={inputId}
        type="search"
        className={styles.input}
        placeholder={SEARCH_LABEL}
        value={value}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
      />
    </div>
  );
}
