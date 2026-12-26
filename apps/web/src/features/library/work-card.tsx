import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { displayCoverKey } from '@estante/shared';
import { workPath } from '../../app/routes';
import { LIBRARY_LABELS } from '../../constants/labels';
import { Pill } from '../../ui';
import { WorkCover } from '../covers/work-cover';
import type { LibraryEntry } from './queries';
import { WorkCardMenu } from './work-card-menu';
import styles from './work-card.module.css';

export interface WorkCardProps {
  entry: LibraryEntry;
  density: 'comfortable' | 'compact';
  onOpenCategories: (entry: LibraryEntry) => void;
  onToggleRead: (entry: LibraryEntry, markAsRead: boolean) => void;
  onRequestDelete: (entry: LibraryEntry) => void;
}

export function WorkCard({
  entry,
  density,
  onOpenCategories,
  onToggleRead,
  onRequestDelete,
}: WorkCardProps): ReactElement {
  const isMultiFile = entry.fileCount >= 2;
  const showUnreadBadge = isMultiFile && entry.unreadCount > 0;
  const showYearPill = !isMultiFile && entry.work.year !== null;
  const showProgressBar = !isMultiFile && entry.unreadCount > 0 && entry.currentFraction > 0;
  const progressPercent = Math.round(Math.min(1, Math.max(0, entry.currentFraction)) * 100);

  return (
    <article className={`${styles.card} ${styles[density]}`}>
      <Link to={workPath(entry.work.id)} className={styles.link} aria-label={entry.work.title}>
        <div className={styles.coverFrame}>
          <WorkCover
            coverKey={displayCoverKey(entry.work)}
            title={entry.work.title}
            size={density === 'compact' ? 'sm' : 'md'}
          />

          {showUnreadBadge ? (
            <span
              className={styles.unreadBadge}
              data-testid="unread-badge"
              aria-label={LIBRARY_LABELS.unreadBadge(entry.unreadCount)}
            >
              {entry.unreadCount}
            </span>
          ) : null}

          {showYearPill ? (
            <Pill tone="neutral" className={styles.yearPill}>
              {entry.work.year}
            </Pill>
          ) : null}

          {showProgressBar ? (
            <div
              className={styles.coverProgress}
              role="progressbar"
              aria-label={`Progresso de ${entry.work.title}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPercent}
            >
              <div className={styles.coverProgressFill} style={{ width: `${progressPercent}%` }} />
            </div>
          ) : null}
        </div>

        <span className={styles.title}>{entry.work.title}</span>
      </Link>

      <div className={styles.menuSlot}>
        <WorkCardMenu
          entry={entry}
          onOpenCategories={onOpenCategories}
          onToggleRead={onToggleRead}
          onRequestDelete={onRequestDelete}
        />
      </div>
    </article>
  );
}
