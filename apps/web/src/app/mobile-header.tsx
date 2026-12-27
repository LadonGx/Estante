import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { SEARCH_LABELS } from '../constants/labels';
import { IconSearch } from '../ui';
import actionStyles from './action-button.module.css';
import { Logo } from './logo';
import { SearchField } from './search-field';
import { SettingsButton } from './settings-button';
import styles from './mobile-header.module.css';

export function MobileHeader(): ReactElement {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const hasQuery = query !== '';

  // Tracks the route where the user opened or edited search so backspacing to "" keeps it open,
  // while navigating to another route without `q` closes it.
  const [openPath, setOpenPath] = useState<string | null>(null);
  if (openPath !== null && openPath !== location.pathname) {
    setOpenPath(null);
  }

  const isOpen = openPath === location.pathname || hasQuery;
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
    setOpenPath(location.pathname);
  }

  function closeSearch(): void {
    shouldFocusInputRef.current = false;
    shouldFocusTriggerRef.current = true;
    setOpenPath(null);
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
    if (openPath !== location.pathname) {
      setOpenPath(location.pathname);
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
