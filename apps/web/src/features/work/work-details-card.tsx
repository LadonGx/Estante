import { useId } from 'react';
import type { ReactElement } from 'react';
import type { Work, WorkFile } from '@estante/shared';
import { KIND_SINGULAR_LABELS, WORK_LABELS } from '../../constants/labels';
import { Pill } from '../../ui';
import { formatSize } from './format-size';
import styles from './work-details-card.module.css';

const countFormatter = new Intl.NumberFormat('pt-BR');

export interface WorkDetailsCardProps {
  work: Work;
  files: readonly WorkFile[];
}

export function WorkDetailsCard({ work, files }: WorkDetailsCardProps): ReactElement {
  const headingId = useId();
  const totalBytes = files.reduce((sum, file) => sum + file.sizeBytes, 0);

  return (
    <section className={styles.card} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>
        {WORK_LABELS.details}
      </h2>

      <dl className={styles.list}>
        <div className={styles.row}>
          <dt className={styles.label}>{WORK_LABELS.type}</dt>
          <dd className={styles.value}>{KIND_SINGULAR_LABELS[work.kind]}</dd>
        </div>

        {work.authors.length > 0 ? (
          <div className={styles.row}>
            <dt className={styles.label}>
              {work.authors.length > 1 ? WORK_LABELS.authors : WORK_LABELS.author}
            </dt>
            <dd className={styles.value}>{work.authors.join(', ')}</dd>
          </div>
        ) : null}

        {work.year !== null ? (
          <div className={styles.row}>
            <dt className={styles.label}>{WORK_LABELS.year}</dt>
            <dd className={styles.value}>{work.year}</dd>
          </div>
        ) : null}

        {work.genres.length > 0 ? (
          <div className={`${styles.row} ${styles.rowAlignedStart}`}>
            <dt className={styles.label}>{WORK_LABELS.genres}</dt>
            <dd className={styles.value}>
              <div className={styles.genres}>
                {work.genres.map((genre) => (
                  <Pill key={genre} tone="neutral" className={styles.genrePill}>
                    {genre}
                  </Pill>
                ))}
              </div>
            </dd>
          </div>
        ) : null}

        {files.length > 0 ? (
          <>
            <div className={styles.row}>
              <dt className={styles.label}>{WORK_LABELS.files}</dt>
              <dd className={styles.value}>{countFormatter.format(files.length)}</dd>
            </div>

            <div className={styles.row}>
              <dt className={styles.label}>{WORK_LABELS.totalSize}</dt>
              <dd className={styles.value}>{formatSize(totalBytes)}</dd>
            </div>
          </>
        ) : null}
      </dl>
    </section>
  );
}
