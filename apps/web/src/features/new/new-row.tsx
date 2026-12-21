import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { workPath } from '../../app/routes';
import { formatRelativeTime } from '../activity/dates';
import { WorkCover } from '../covers/work-cover';
import type { NewEntry } from './new-entries';
import styles from '../activity/activity-list.module.css';

export interface NewRowProps {
  entry: NewEntry;
  /** False when the work has a single file in the snapshot and its label equals the work title. */
  showFileLabel: boolean;
  now: Date;
}

/** One recently imported file of `/novos`: the whole row is a link to the work details. */
export function NewRow({ entry, showFileLabel, now }: NewRowProps): ReactElement {
  const { file, work } = entry;

  return (
    <li className={styles.row}>
      <Link to={workPath(work.id)} className={styles.link}>
        <span className={styles.coverSlot}>
          <WorkCover
            coverKey={file.coverKey ?? work.coverKey}
            title={work.title}
            size="sm"
            className={styles.cover}
          />
        </span>
        <span className={styles.text}>
          <span className={styles.workTitle}>{work.title}</span>
          {showFileLabel ? <span className={styles.fileLabel}>{file.label}</span> : null}
        </span>
        <span className={styles.meta}>
          <span className={styles.time}>{formatRelativeTime(file.importedAt, now)}</span>
        </span>
      </Link>
    </li>
  );
}
