import { useId } from 'react';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { displayCoverKey } from '@estante/shared';
import { readerPath, workPath } from '../../app/routes';
import { LIBRARY_LABELS } from '../../constants/labels';
import { ProgressBar } from '../../ui';
import { WorkCover } from '../covers/work-cover';
import { IconPlay } from './library-icons';
import type { LibraryEntry } from './queries';
import styles from './continue-reading-strip.module.css';

export interface ContinueReadingStripProps {
  entries: LibraryEntry[];
}

export function ContinueReadingStrip({ entries }: ContinueReadingStripProps): ReactElement | null {
  const headingId = useId();

  if (entries.length === 0) {
    return null;
  }

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>
        {LIBRARY_LABELS.continueReading}
      </h2>

      <div className={styles.track}>
        {entries.map((entry) => (
          <article key={entry.work.id} className={styles.card}>
            <Link
              to={workPath(entry.work.id)}
              className={styles.workLink}
              aria-label={entry.work.title}
            >
              <div className={styles.coverSlot}>
                <WorkCover
                  coverKey={displayCoverKey(entry.work)}
                  title={entry.work.title}
                  size="sm"
                  className={styles.cover}
                />
              </div>
              <div className={styles.meta}>
                <span className={styles.title}>{entry.work.title}</span>
                <span className={styles.fileLabel}>{entry.current.file.label}</span>
                <div className={styles.progress}>
                  <ProgressBar
                    value={entry.currentFraction}
                    label={`Progresso de ${entry.work.title}`}
                  />
                </div>
              </div>
            </Link>

            <Link
              to={readerPath(entry.current.file.id)}
              className={styles.playLink}
              aria-label={`${LIBRARY_LABELS.play} ${entry.work.title}`}
              title={LIBRARY_LABELS.play}
            >
              <IconPlay size={16} />
            </Link>
          </article>
        ))}
      </div>
    </section>
  );
}
