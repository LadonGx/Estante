import type { ReactElement, ReactNode } from 'react';
import styles from './empty-state.module.css';

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
  /** `page` is the large form of the library, new and history pages. */
  variant?: 'default' | 'page';
}

export function EmptyState({
  title,
  description,
  action,
  icon,
  variant = 'default',
}: EmptyStateProps): ReactElement {
  return (
    <div className={variant === 'page' ? `${styles.container} ${styles.page}` : styles.container}>
      {icon !== undefined && (
        <div className={styles.icon} aria-hidden="true">
          {icon}
        </div>
      )}
      <h2 className={styles.title}>{title}</h2>
      {description !== undefined && <p className={styles.description}>{description}</p>}
      {action !== undefined && <div className={styles.action}>{action}</div>}
    </div>
  );
}
