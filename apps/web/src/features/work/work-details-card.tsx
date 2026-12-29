import { useId, useMemo } from 'react';
import type { ReactElement } from 'react';
import { formatFileCount, type Progress, type Work, type WorkFile } from '@estante/shared';
import { genreLabel, themeLabel, TRACKER_NAMES, WORK_LABELS } from '../../constants/labels';
import { useAppSettings } from '../../data/repos';
import { Pill } from '../../ui';
import { formatSize } from './format-size';
import styles from './work-details-card.module.css';

const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export interface WorkDetailsCardProps {
  work: Work;
  files: readonly WorkFile[];
  progress?: readonly Progress[];
  busy?: boolean;
  onOpenMetadata?: () => void;
}

export function WorkDetailsCard({
  work,
  files,
  progress = [],
  busy = false,
  onOpenMetadata,
}: WorkDetailsCardProps): ReactElement {
  const genresHeadingId = useId();
  const themesHeadingId = useId();
  const trackersHeadingId = useId();
  const shelfHeadingId = useId();

  const metadataLanguage = useAppSettings()?.metadataLanguage ?? 'pt-BR';

  const progressByFileId = useMemo(
    () => new Map(progress.map((entry) => [entry.workFileId, entry])),
    [progress],
  );
  const readCount = useMemo(
    () => files.filter((file) => progressByFileId.get(file.id)?.completed === true).length,
    [files, progressByFileId],
  );
  const totalBytes = useMemo(() => files.reduce((sum, file) => sum + file.sizeBytes, 0), [files]);

  const hasSynopsis = (work.description?.trim().length ?? 0) > 0;
  const showSwapMetadata =
    (work.kind === 'manga' || work.kind === 'comic') && hasSynopsis && onOpenMetadata !== undefined;
  const hasTrackers = work.externalIds.anilist !== null || work.externalIds.mal !== null;

  return (
    <div className={styles.column}>
      {work.genres.length > 0 ? (
        <section className={styles.block} aria-labelledby={genresHeadingId}>
          <h2 id={genresHeadingId} className={styles.heading}>
            {WORK_LABELS.genres}
          </h2>
          <div className={styles.pills}>
            {work.genres.map((genre) => (
              <Pill key={genre} tone="neutral" className={styles.tagPill}>
                {genreLabel(genre, metadataLanguage)}
              </Pill>
            ))}
          </div>
        </section>
      ) : null}

      {work.themes.length > 0 ? (
        <section className={styles.block} aria-labelledby={themesHeadingId}>
          <h2 id={themesHeadingId} className={styles.heading}>
            {WORK_LABELS.themes}
          </h2>
          <div className={styles.pills}>
            {work.themes.map((theme) => (
              <Pill key={theme} tone="neutral" className={styles.tagPill}>
                {themeLabel(theme, metadataLanguage)}
              </Pill>
            ))}
          </div>
        </section>
      ) : null}

      {hasTrackers ? (
        <section className={styles.block} aria-labelledby={trackersHeadingId}>
          <h2 id={trackersHeadingId} className={styles.heading}>
            {WORK_LABELS.trackers}
          </h2>
          <div className={styles.trackers}>
            {work.externalIds.anilist !== null ? (
              <a
                href={`https://anilist.co/manga/${work.externalIds.anilist}`}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.trackerLink}
              >
                <span>{TRACKER_NAMES.anilist}</span>{' '}
                <span className="visually-hidden">{WORK_LABELS.opensInNewTab}</span>
              </a>
            ) : null}
            {work.externalIds.mal !== null ? (
              <a
                href={`https://myanimelist.net/manga/${work.externalIds.mal}`}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.trackerLink}
              >
                <span>{TRACKER_NAMES.mal}</span>{' '}
                <span className="visually-hidden">{WORK_LABELS.opensInNewTab}</span>
              </a>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className={styles.block} aria-labelledby={shelfHeadingId}>
        <h2 id={shelfHeadingId} className={styles.heading}>
          {WORK_LABELS.onYourShelf}
        </h2>
        <dl className={styles.list}>
          <div className={styles.row}>
            <dt className={styles.label}>{WORK_LABELS.readCount}</dt>
            <dd className={styles.value}>
              {WORK_LABELS.readOf(readCount, formatFileCount(files))}
            </dd>
          </div>

          <div className={styles.row}>
            <dt className={styles.label}>{WORK_LABELS.size}</dt>
            <dd className={styles.value}>{formatSize(totalBytes)}</dd>
          </div>

          <div className={styles.row}>
            <dt className={styles.label}>{WORK_LABELS.addedAt}</dt>
            <dd className={styles.value}>{dateFormatter.format(new Date(work.createdAt))}</dd>
          </div>
        </dl>
      </section>

      {work.metadataSource !== null || showSwapMetadata ? (
        <div className={styles.metadataFooter}>
          {work.metadataSource !== null ? (
            <p className={styles.credit}>{WORK_LABELS.metadataCredit}</p>
          ) : null}
          {showSwapMetadata ? (
            <button
              type="button"
              className={styles.swapButton}
              onClick={onOpenMetadata}
              disabled={busy}
            >
              {WORK_LABELS.swapMetadata}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
