import { useId, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, ReactElement, Ref } from 'react';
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

interface SeenLocation {
  key: string;
  query: string;
}

/** Tagged in `location.state` so our own `setSearchParams` echoes never overwrite a newer draft. */
const SEARCH_STATE_KEY = '__estanteSearchId';
let nextSearchId = 0;

function readSearchStateId(state: unknown): number | null {
  if (typeof state !== 'object' || state === null) return null;
  const value = (state as Record<string, unknown>)[SEARCH_STATE_KEY];
  return typeof value === 'number' ? value : null;
}

export interface SearchFieldProps {
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** Called when the user focuses or edits the field. */
  onInteract?: () => void;
}

/**
 * Search of the persistent app shell (spec 05):
 * on the library route typing updates `q` in place (keeping `aba`); on any other route typing
 * only changes the field and Enter navigates to `/?q=<term>`.
 */
export function SearchField({ className, inputRef, onInteract }: SearchFieldProps): ReactElement {
  const inputId = useId();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const onLibrary = location.pathname === ROUTES.library;
  const [draft, setDraft] = useState<Draft>({ path: location.pathname, value: query });
  const [seen, setSeen] = useState<SeenLocation>({ key: location.key, query });
  const [sent, setSent] = useState<readonly number[]>([]);

  // A draft and any in-flight `q` updates belong to the route they were typed on: drop both on a
  // route change (React's "adjust state while rendering" pattern) so nothing leaks across visits.
  if (draft.path !== location.pathname) {
    setDraft({ path: location.pathname, value: query });
    setSeen({ key: location.key, query });
    if (sent.length > 0) setSent([]);
  } else if (seen.key !== location.key || seen.query !== query) {
    const queryChanged = seen.query !== query;
    setSeen({ key: location.key, query });
    const stateId = readSearchStateId(location.state);
    const index = stateId === null ? -1 : sent.indexOf(stateId);
    if (index !== -1) {
      // Our own echo settled: drop it and any skipped earlier echoes without disturbing the draft.
      setSent(sent.slice(index + 1));
    } else if (queryChanged || sent.length > 0) {
      // Someone else navigated (Back, link, Limpar busca): replace the draft and forget the echoes
      // still on their way, which this navigation replaced even when `q` ended up the same.
      if (sent.length > 0) setSent([]);
      setDraft({ path: location.pathname, value: query });
    }
  }

  // Always show the local draft on the current route so typing keeps the caret and never drops
  // characters while the router catches up; external `q` changes update `draft` above.
  const value = draft.path !== location.pathname ? query : draft.value;

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    const next = event.target.value;
    onInteract?.();
    setDraft({ path: location.pathname, value: next });
    if (!onLibrary) {
      return;
    }

    const id = ++nextSearchId;
    setSent((previous) => [...previous, id]);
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
      { replace: true, state: { [SEARCH_STATE_KEY]: id } },
    );
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== 'Enter' || onLibrary) {
      return;
    }

    event.preventDefault();
    const term = value.trim();
    void navigate(term === '' ? ROUTES.library : `${ROUTES.library}?q=${encodeURIComponent(term)}`);
    // Enter hands the term over to the library `q`; the draft must not survive the visit.
    setDraft({ path: ROUTES.library, value: '' });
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
        ref={inputRef}
        id={inputId}
        type="search"
        className={styles.input}
        placeholder={SEARCH_LABEL}
        value={value}
        onFocus={onInteract}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
      />
    </div>
  );
}
