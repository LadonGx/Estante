import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { useLocation, NavigationType, useNavigationType, useSearchParams } from 'react-router';
import { SEARCH_LABELS } from '../constants/labels';
import { IconSearch } from '../ui';
import actionStyles from './action-button.module.css';
import { Logo } from './logo';
import { SearchField } from './search-field';
import { SettingsButton } from './settings-button';
import styles from './mobile-header.module.css';

interface OpenAt {
  path: string;
  key: string;
}

export function MobileHeader(): ReactElement {
  const location = useLocation();
  const navigationType = useNavigationType();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const hasQuery = query !== '';

  // The history entry where the user opened or edited the search. Typing replaces the entry, so
  // backspacing to "" keeps the field open; Back or a link to an address without `q` closes it.
  const [openAt, setOpenAt] = useState<OpenAt | null>(null);
  if (openAt !== null && openAt.key !== location.key) {
    const stays =
      openAt.path === location.pathname && (hasQuery || navigationType === NavigationType.Replace);
    setOpenAt(stays ? { path: location.pathname, key: location.key } : null);
  }

  const isOpen = openAt !== null || hasQuery;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const shouldFocusInputRef = useRef(false);
  const shouldFocusTriggerRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      if (shouldFocusInputRef.current) {
        shouldFocusInputRef.current = false;
        inputRef.current?.focus();
      }
      return;
    }

    if (shouldFocusTriggerRef.current) {
      shouldFocusTriggerRef.current = false;
      triggerRef.current?.focus();
    }
  }, [isOpen]);

  function openSearch(): void {
    shouldFocusTriggerRef.current = false;
    shouldFocusInputRef.current = true;
    setOpenAt({ path: location.pathname, key: location.key });
  }

  function closeSearch(): void {
    shouldFocusInputRef.current = false;
    shouldFocusTriggerRef.current = true;
    setOpenAt(null);
    if (searchParams.has('q')) {
      setSearchParams(
        (previous) => {
          const params = new URLSearchParams(previous);
          params.delete('q');
          return params;
        },
        { replace: true },
      );
    }
  }

  function handleInteract(): void {
    if (openAt === null) {
      setOpenAt({ path: location.pathname, key: location.key });
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (isOpen && event.key === 'Escape') {
      event.preventDefault();
      closeSearch();
    }
  }

  return (
    <header className={styles.header} onKeyDown={handleKeyDown}>
      {isOpen ? (
        <>
          <SearchField className={styles.search} inputRef={inputRef} onInteract={handleInteract} />
          <button type="button" className={styles.close} onClick={closeSearch}>
            {SEARCH_LABELS.close}
          </button>
        </>
      ) : (
        <>
          <Logo />
          <div className={styles.actions}>
            <button
              ref={triggerRef}
              type="button"
              className={actionStyles.actionButton}
              aria-label={SEARCH_LABELS.open}
              title={SEARCH_LABELS.open}
              onClick={openSearch}
            >
              <IconSearch />
            </button>
            <SettingsButton />
          </div>
        </>
      )}
    </header>
  );
}
