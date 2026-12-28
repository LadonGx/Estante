import { memo } from 'react';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { displayCoverKey } from '@estante/shared';
import { workPath } from '../../app/routes';
import { LIBRARY_LABELS } from '../../constants/labels';
import { Pill } from '../../ui';
import { WorkCover } from '../covers/work-cover';
import type { LibraryEntry } from './queries';
import { WorkCardMenu, type WorkActions } from './work-card-menu';
import styles from './work-card.module.css';

export interface WorkCardProps extends WorkActions {
  entry: LibraryEntry;
  density: 'comfortable' | 'compact';
}

export const WorkCard = memo(function WorkCard({
  entry,
  density,
  ...actions
}: WorkCardProps): ReactElement {
  const isMultiFile = entry.fileCount >= 2;
  const showUnreadBadge = isMultiFile && entry.unreadCount > 0;
  // The comfortable cover carries the unread count and nothing else.
  const isCompact = density === 'compact';
  const showYearPill = isCompact && !isMultiFile && entry.work.year !== null;
  const showProgressBar =
    isCompact && !isMultiFile && entry.unreadCount > 0 && entry.currentFraction > 0;
  const progressPercent = Math.round(Math.min(1, Math.max(0, entry.currentFraction)) * 100);
  const authors = entry.work.authors.join(', ');

  return (
    <article className={`${styles.card} ${styles[density]}`}>
      <Link to={workPath(entry.work.id)} className={styles.link} aria-label={entry.work.title}>
        <div className={styles.coverFrame}>
          <WorkCover
            coverKey={displayCoverKey(entry.work)}
            title={entry.work.title}
            size={isCompact ? 'sm' : 'md'}
            className={styles.cover}
          />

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

        <span className={styles.text}>
          <span className={styles.title}>{entry.work.title}</span>
          {authors !== '' ? <span className={styles.author}>{authors}</span> : null}
        </span>
      </Link>

      {/* Outside the link, whose label would hide it. */}
      {showUnreadBadge ? (
        <span
          className={styles.unreadBadge}
          data-testid="unread-badge"
          role="img"
          aria-label={LIBRARY_LABELS.unreadBadge(entry.unreadCount)}
        >
          {entry.unreadCount}
        </span>
      ) : null}

      <div className={styles.menuSlot}>
        <WorkCardMenu entry={entry} {...actions} />
      </div>
    </article>
  );
});
