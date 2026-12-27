import { useCallback } from 'react';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { displayCoverKey } from '@estante/shared';
import { readerPath } from '../../app/routes';
import { FILE_LIST_LABELS, HISTORY_LABELS } from '../../constants/labels';
import { IconButton, IconClose, ProgressBar } from '../../ui';
import { formatRelativeTime } from '../activity/dates';
import { WorkCover } from '../covers/work-cover';
import { getFileRowVisualState } from '../work/file-row';
import { IconCheck } from '../work/work-icons';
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
 * One work of the history: the whole row is a link to the file the row opens, followed by a
 * sibling remove button (never nested in the link). The feature never writes `Progress`.
 */
export function HistoryRow({ entry, now, onRemove, registerLink }: HistoryRowProps): ReactElement {
  const { work, lastFile, lastProgress, destination, destinationNote } = entry;
  const state = getFileRowVisualState(lastProgress);

  const setLink = useCallback(
    (node: HTMLAnchorElement | null) => {
      registerLink(work.id, node);
    },
    [registerLink, work.id],
  );

  const note =
    destinationNote === 'next'
      ? HISTORY_LABELS.next(destination.label)
      : destinationNote === 'reread'
        ? HISTORY_LABELS.reread
        : null;

  function renderState(): ReactElement | null {
    if (state.kind === 'completed') {
      return (
        <span className={styles.completedMark} role="img" aria-label={FILE_LIST_LABELS.read}>
          <IconCheck size={16} />
        </span>
      );
    }

    if (state.kind === 'in-progress') {
      return (
        <span className={styles.progressBlock}>
          <span className={styles.progressText}>{state.label}</span>
          <span className={styles.progressBar}>
            <ProgressBar
              value={state.fraction}
              label={FILE_LIST_LABELS.progressOf(lastFile.label)}
            />
          </span>
        </span>
      );
    }

    return null;
  }

  return (
    <li className={styles.row}>
      <Link to={readerPath(destination.id)} ref={setLink} className={styles.link}>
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
          <span className={styles.fileLabel}>{lastFile.label}</span>
          {note !== null ? <span className={styles.note}>{note}</span> : null}
        </span>
        <span className={styles.meta}>
          {renderState()}
          <span className={styles.time}>{formatRelativeTime(historyRowIso(entry), now)}</span>
        </span>
      </Link>

      <IconButton label={HISTORY_LABELS.remove(work.title)} onClick={() => onRemove(entry)}>
        <IconClose size={18} />
      </IconButton>
    </li>
  );
}
