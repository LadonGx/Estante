import type { ReactElement } from 'react';
import { Link, useNavigate } from 'react-router';
import { readerPath, workPath } from '../../app/routes';
import { NEW_LABELS } from '../../constants/labels';
import { IconBook, IconInfo, type MenuItem } from '../../ui';
import { formatImportedTime, formatRelativeTime } from '../activity/dates';
import { ActivityRowMenu } from '../activity/work-menu';
import { WorkCover } from '../covers/work-cover';
import { IconPlay } from '../library/library-icons';
import type { NewEntry } from './new-entries';
import styles from '../activity/activity-list.module.css';

export interface NewRowProps {
  entry: NewEntry;
  /** False when the work has a single file in the snapshot and its label equals the work title. */
  showFileLabel: boolean;
  /** True for the first file ever imported to the work. */
  isNewWork: boolean;
  now: Date;
  onOpenDetails: (entry: NewEntry) => void;
}

function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);
}

/** One recently imported file of `/novos`: row opens the work, play opens the file, ⋮ has actions. */
export function NewRow({
  entry,
  showFileLabel,
  isNewWork,
  now,
  onOpenDetails,
}: NewRowProps): ReactElement {
  const { file, work } = entry;
  const navigate = useNavigate();

  const label = showFileLabel ? file.label : null;
  const fileTitle = file.title !== null && file.title.trim() !== '' ? file.title : null;
  const includeFileTitle =
    fileTitle !== null && fileTitle !== file.label && fileTitle !== work.title;
  const base = [label, includeFileTitle ? fileTitle : null]
    .filter((part): part is string => part !== null)
    .join(', ');

  const newWorkUpper = capitalize(NEW_LABELS.newWork);
  const desktopSuffix = isNewWork ? (base === '' ? newWorkUpper : `, ${NEW_LABELS.newWork}`) : '';
  const importedTime = formatImportedTime(file.importedAt, now);
  const desktopTime = formatRelativeTime(file.importedAt, now);

  const items: MenuItem[] = [
    {
      id: 'open',
      label: NEW_LABELS.openWork,
      icon: <IconBook size={18} />,
      onSelect: () => {
        void navigate(workPath(work.id));
      },
    },
    {
      id: 'details',
      label: NEW_LABELS.fileDetails,
      icon: <IconInfo size={18} />,
      onSelect: () => onOpenDetails(entry),
    },
  ];

  return (
    <li className={styles.row}>
      <Link to={workPath(work.id)} className={styles.link} aria-label={work.title}>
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
          {base !== '' || isNewWork ? (
            <span
              className={
                base === '' ? `${styles.detail} ${styles.detailDesktopOnly}` : styles.detail
              }
            >
              {base}
              {desktopSuffix !== '' ? (
                <span className={styles.desktopNew}>{desktopSuffix}</span>
              ) : null}
            </span>
          ) : null}
          <span className={styles.mobileTime}>
            {isNewWork ? (
              <span className={styles.mobileTimeParts}>
                <span className={styles.mobileTimePart}>
                  <span className={styles.mobileTimeText}>{newWorkUpper}</span>
                </span>{' '}
                <span className={styles.mobileTimePart}>
                  <span className={styles.mobileTimeText}>{importedTime}</span>
                </span>
              </span>
            ) : (
              importedTime
            )}
          </span>
        </span>
      </Link>

      <span className={styles.desktopTime}>{desktopTime}</span>

      <Link
        to={readerPath(file.id)}
        className={styles.playLink}
        aria-label={NEW_LABELS.play(work.title, file.label)}
      >
        <IconPlay size={16} />
      </Link>

      <span className={styles.menuSlot}>
        <ActivityRowMenu work={work} coverKey={file.coverKey ?? work.coverKey} items={items} />
      </span>
    </li>
  );
}
