import { useCallback } from 'react';
import type { ReactElement } from 'react';
import { Link, useNavigate } from 'react-router';
import { displayCoverKey } from '@estante/shared';
import { readerPath, workPath } from '../../app/routes';
import { HISTORY_LABELS } from '../../constants/labels';
import { IconBook, IconClose, type MenuItem } from '../../ui';
import { formatPosition } from '../activity/format-position';
import { formatRelativeTime } from '../activity/dates';
import { ActivityRowMenu } from '../activity/work-menu';
import { WorkCover } from '../covers/work-cover';
import { IconPlay } from '../library/library-icons';
import type { HistoryEntry } from './history-entries';
import styles from '../activity/activity-list.module.css';

/** The timestamp a history row is grouped by and shows: the work's `lastReadAt`. */
export function historyRowIso(entry: HistoryEntry): string {
  return entry.work.lastReadAt ?? entry.lastProgress.lastReadAt ?? '';
}

export interface HistoryRowProps {
  entry: HistoryEntry;
  now: Date;
  onRemove: (entry: HistoryEntry) => void;
  /** Lets the page find the row's link again to move focus there after another row is removed. */
  registerLink: (workId: string, node: HTMLAnchorElement | null) => void;
}

/**
 * One work of the history: the row opens the work, play opens `destination`, and ⋮ has the
 * actions. The feature never writes `Progress`.
 */
export function HistoryRow({ entry, now, onRemove, registerLink }: HistoryRowProps): ReactElement {
  const { work, lastFile, lastProgress, fileCount, destination, destinationNote } = entry;
  const navigate = useNavigate();

  const setLink = useCallback(
    (node: HTMLAnchorElement | null) => {
      registerLink(work.id, node);
    },
    [registerLink, work.id],
  );

  const detail = formatPosition({
    file: lastFile,
    progress: lastProgress,
    fileCount,
    workTitle: work.title,
    style: 'history',
  });
  const note =
    destinationNote === 'next'
      ? HISTORY_LABELS.next(destination.label)
      : destinationNote === 'reread'
        ? HISTORY_LABELS.reread
        : null;
  const time = formatRelativeTime(historyRowIso(entry), now);
  const items: MenuItem[] = [
    {
      id: 'open',
      label: HISTORY_LABELS.openWork,
      icon: <IconBook size={18} />,
      onSelect: () => {
        void navigate(workPath(work.id));
      },
    },
    {
      id: 'remove',
      label: HISTORY_LABELS.removeItem,
      icon: <IconClose size={18} />,
      danger: true,
      separatorBefore: true,
      onSelect: () => onRemove(entry),
    },
  ];

  return (
    <li className={styles.row}>
      <Link to={workPath(work.id)} ref={setLink} className={styles.link} aria-label={work.title}>
        <span className={styles.coverSlot}>
          <WorkCover
            coverKey={displayCoverKey(work)}
            title={work.title}
            size="sm"
            className={styles.cover}
          />
        </span>
        <span className={styles.text}>
          <span className={styles.workTitle}>{work.title}</span>
          {detail !== '' ? <span className={styles.detail}>{detail}</span> : null}
          {note !== null ? <span className={styles.note}>{note}</span> : null}
          <span className={styles.mobileTime}>{time}</span>
        </span>
      </Link>

      <span className={styles.desktopTime}>{time}</span>

      <Link
        to={readerPath(destination.id)}
        className={styles.playLink}
        aria-label={HISTORY_LABELS.play(work.title)}
      >
        <IconPlay size={16} />
      </Link>

      <span className={styles.menuSlot}>
        <ActivityRowMenu work={work} coverKey={displayCoverKey(work)} items={items} />
      </span>
    </li>
  );
}
