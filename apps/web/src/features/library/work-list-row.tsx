import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { displayCoverKey } from '@estante/shared';
import { workPath } from '../../app/routes';
import { LIBRARY_LABELS } from '../../constants/labels';
import { Pill, ProgressBar } from '../../ui';
import { WorkCover } from '../covers/work-cover';
import type { LibraryEntry } from './queries';
import { WorkCardMenu } from './work-card-menu';
import styles from './work-list-row.module.css';

export interface WorkListRowProps {
  entry: LibraryEntry;
  onOpenCategories: (entry: LibraryEntry) => void;
  onToggleRead: (entry: LibraryEntry, markAsRead: boolean) => void;
  onRequestDelete: (entry: LibraryEntry) => void;
}

export function WorkListRow({
  entry,
  onOpenCategories,
  onToggleRead,
  onRequestDelete,
}: WorkListRowProps): ReactElement {
  const isMultiFile = entry.fileCount >= 2;
  const showUnreadBadge = isMultiFile && entry.unreadCount > 0;
  const showYearPill = !isMultiFile && entry.work.year !== null;
  const showProgress = !isMultiFile && entry.unreadCount > 0 && entry.currentFraction > 0;

  return (
    <article className={styles.row}>
      <Link to={workPath(entry.work.id)} className={styles.link} aria-label={entry.work.title}>
        <div className={styles.coverSlot}>
          <WorkCover
            coverKey={displayCoverKey(entry.work)}
            title={entry.work.title}
            size="sm"
            className={styles.cover}
          />
        </div>

        <div className={styles.body}>
          <span className={styles.title}>{entry.work.title}</span>
          <div className={styles.meta}>
            <span className={styles.fileLabel}>{entry.current.file.label}</span>
            {isMultiFile ? <span className={styles.count}>{entry.fileCount} arquivos</span> : null}
            {showYearPill ? <Pill tone="neutral">{entry.work.year}</Pill> : null}
          </div>
          {showProgress ? (
            <div className={styles.progress}>
              <ProgressBar
                value={entry.currentFraction}
                label={`Progresso de ${entry.work.title}`}
              />
            </div>
          ) : null}
        </div>

        {showUnreadBadge ? (
          <span
            className={styles.unreadBadge}
            data-testid="unread-badge"
            aria-label={LIBRARY_LABELS.unreadBadge(entry.unreadCount)}
          >
            {entry.unreadCount}
          </span>
        ) : null}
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
