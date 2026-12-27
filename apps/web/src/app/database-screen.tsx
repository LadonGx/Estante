import type { ReactElement } from 'react';
import { DATABASE_LABELS } from '../constants/labels';
import { Button, EmptyState, IconAlert, IconInfo, IconSparkle } from '../ui';
import styles from './database-screen.module.css';

export type DatabaseScreenStatus = 'blocked' | 'outdated' | 'failed';

export interface DatabaseScreenProps {
  status: DatabaseScreenStatus;
  onRetry: () => void;
  /** Defaults to `window.location.reload()`; tests inject a spy. */
  onReload?: () => void;
}

function defaultReload(): void {
  window.location.reload();
}

/**
 * Full-screen message shown when the database cannot be used yet (`blocked`, `failed`) or when a
 * newer version took over in another tab (`outdated`).
 */
export function DatabaseScreen({
  status,
  onRetry,
  onReload = defaultReload,
}: DatabaseScreenProps): ReactElement {
  const content =
    status === 'blocked'
      ? {
          icon: <IconInfo size={24} />,
          title: DATABASE_LABELS.blockedTitle,
          description: DATABASE_LABELS.blockedDescription,
          action: undefined,
        }
      : status === 'outdated'
        ? {
            icon: <IconSparkle size={24} />,
            title: DATABASE_LABELS.outdatedTitle,
            description: DATABASE_LABELS.outdatedDescription,
            action: (
              <Button variant="primary" onClick={onReload}>
                {DATABASE_LABELS.outdatedAction}
              </Button>
            ),
          }
        : {
            icon: <IconAlert size={24} className={styles.dangerIcon} />,
            title: DATABASE_LABELS.failedTitle,
            description: DATABASE_LABELS.failedDescription,
            action: (
              <Button variant="primary" onClick={onRetry}>
                {DATABASE_LABELS.failedAction}
              </Button>
            ),
          };

  return (
    <main className={styles.screen}>
      <div className={styles.content} role="alert">
        <EmptyState
          icon={content.icon}
          title={content.title}
          description={content.description}
          action={content.action}
        />
      </div>
    </main>
  );
}
