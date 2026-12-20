import type { ReactElement } from 'react';
import { Link } from 'react-router';
import type { WorkFile } from '@estante/shared';
import { readerPath } from '../../../../app/routes';
import { READER_LABELS } from '../../../../constants/labels';
import { IconChevronLeft, IconChevronRight } from './hud-icons';
import styles from './file-navigator.module.css';

export interface FileNavigatorProps {
  currentFile: WorkFile;
  files: WorkFile[];
}

export function FileNavigator({ currentFile, files }: FileNavigatorProps): ReactElement {
  const currentIndex = files.findIndex((item) => item.id === currentFile.id);
  const count = Math.max(files.length, 1);
  const position = currentIndex >= 0 ? currentIndex + 1 : 1;
  const previousFile = currentIndex > 0 ? (files[currentIndex - 1] ?? null) : null;
  const nextFile =
    currentIndex >= 0 && currentIndex < files.length - 1 ? (files[currentIndex + 1] ?? null) : null;

  const positionText = READER_LABELS.filePosition(position, count);
  const slashIndex = positionText.indexOf('/');

  return (
    <div className={styles.chip} onClick={(event) => event.stopPropagation()}>
      {previousFile ? (
        <Link
          to={readerPath(previousFile.id)}
          className={styles.navButton}
          aria-label={READER_LABELS.previousFile}
          title={READER_LABELS.previousFile}
        >
          <IconChevronLeft size={16} />
        </Link>
      ) : (
        <button
          type="button"
          disabled
          className={styles.navButton}
          aria-label={READER_LABELS.previousFile}
        >
          <IconChevronLeft size={16} />
        </button>
      )}

      <span className={styles.info}>
        <span className={styles.label}>{currentFile.label}</span>
        <span className={styles.separator} aria-hidden="true">
          ·
        </span>
        <span className={styles.position}>
          {slashIndex >= 0 ? (
            <>
              <span>{positionText.slice(0, slashIndex)}</span>
              <span className={styles.positionTotal}>{positionText.slice(slashIndex)}</span>
            </>
          ) : (
            positionText
          )}
        </span>
      </span>

      {nextFile ? (
        <Link
          to={readerPath(nextFile.id)}
          className={styles.navButton}
          aria-label={READER_LABELS.nextFile}
          title={READER_LABELS.nextFile}
        >
          <IconChevronRight size={16} />
        </Link>
      ) : (
        <button
          type="button"
          disabled
          className={styles.navButton}
          aria-label={READER_LABELS.nextFile}
        >
          <IconChevronRight size={16} />
        </button>
      )}
    </div>
  );
}
