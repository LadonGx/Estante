import type { ReactElement } from 'react';
import { useNavigate } from 'react-router';
import { ROUTES } from '../../app/routes';
import { LIBRARY_LABELS } from '../../constants/labels';
import { Button, EmptyState, IconLibrary, IconSearch } from '../../ui';
import styles from './library-empty.module.css';

export interface LibraryEmptyProps {
  variant: 'empty-library' | 'no-results';
  hasSearch?: boolean;
  onClearSearch?: () => void;
}

export function LibraryEmpty({
  variant,
  hasSearch = false,
  onClearSearch,
}: LibraryEmptyProps): ReactElement {
  const navigate = useNavigate();

  if (variant === 'empty-library') {
    return (
      <div className={styles.wrapper}>
        <EmptyState
          icon={<IconLibrary size={28} />}
          title={LIBRARY_LABELS.emptyTitle}
          action={
            <Button variant="primary" onClick={() => void navigate(ROUTES.import)}>
              {LIBRARY_LABELS.emptyAction}
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className={styles.wrapper}>
      <EmptyState
        icon={<IconSearch size={28} />}
        title={LIBRARY_LABELS.noResults}
        action={
          hasSearch && onClearSearch ? (
            <Button variant="secondary" onClick={onClearSearch}>
              {LIBRARY_LABELS.clearSearch}
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}
