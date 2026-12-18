import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { resolveCurrentWorkFile, type Progress, type Work, type WorkFile } from '@estante/shared';
import { readerPath } from '../../app/routes';
import { KIND_SINGULAR_LABELS, WORK_LABELS } from '../../constants/labels';
import { IconButton, Menu, Pill } from '../../ui';
import { useCoverUrl } from '../covers/use-cover-url';
import { WorkCover } from '../covers/work-cover';
import { IconBookmark, IconMoreVertical, IconPlay, IconReread, IconSliders } from './work-icons';
import styles from './work-hero.module.css';

export interface WorkHeroProps {
  work: Work;
  files: readonly WorkFile[];
  progress: readonly Progress[];
  hasReaderSettings: boolean;
  busy: boolean;
  onOpenSettings: () => void;
  onOpenCategories: () => void;
  onOpenEdit: () => void;
  onRequestDelete: () => void;
}

export function WorkHero({
  work,
  files,
  progress,
  hasReaderSettings,
  busy,
  onOpenSettings,
  onOpenCategories,
  onOpenEdit,
  onRequestDelete,
}: WorkHeroProps): ReactElement {
  const bannerUrl = useCoverUrl(work.coverKey);
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);
  const showBannerImage = bannerUrl !== null && failedBannerUrl !== bannerUrl;

  const progressByFileId = useMemo(
    () => new Map(progress.map((entry) => [entry.workFileId, entry])),
    [progress],
  );
  const current = useMemo(
    () => resolveCurrentWorkFile(files, progressByFileId),
    [files, progressByFileId],
  );

  const ctaLabel =
    current === null
      ? null
      : current.mode === 'start'
        ? WORK_LABELS.start
        : current.mode === 'reread'
          ? WORK_LABELS.reread
          : WORK_LABELS.continue(current.file.label);

  return (
    <header className={styles.hero}>
      <div className={styles.banner} aria-hidden="true">
        {showBannerImage ? (
          <img
            src={bannerUrl}
            alt=""
            decoding="async"
            className={styles.bannerImage}
            onError={() => setFailedBannerUrl(bannerUrl)}
          />
        ) : (
          <div className={styles.bannerFallback} />
        )}
        <div className={styles.bannerScrim} />
      </div>

      <div className={styles.content}>
        <div className={styles.coverSlot}>
          <WorkCover
            coverKey={work.coverKey}
            title={work.title}
            size="lg"
            className={styles.cover}
          />
        </div>

        <div className={styles.meta}>
          <div className={styles.badges}>
            <Pill tone="accent">{KIND_SINGULAR_LABELS[work.kind]}</Pill>
            {work.year !== null ? <Pill tone="neutral">{work.year}</Pill> : null}
          </div>

          <h1 className={styles.title}>{work.title}</h1>

          {work.authors.length > 0 ? (
            <p className={styles.authors}>{work.authors.join(', ')}</p>
          ) : null}

          <div className={styles.actions}>
            {current !== null && ctaLabel !== null ? (
              <Link to={readerPath(current.file.id)} className={styles.cta}>
                {current.mode === 'reread' ? <IconReread size={16} /> : <IconPlay size={16} />}
                <span>{ctaLabel}</span>
              </Link>
            ) : null}

            <div className={styles.iconActions}>
              {hasReaderSettings ? (
                <IconButton
                  label={WORK_LABELS.readerSettings}
                  className={styles.actionButton}
                  onClick={onOpenSettings}
                  disabled={busy}
                >
                  <IconSliders size={18} />
                </IconButton>
              ) : null}

              <IconButton
                label={WORK_LABELS.categories}
                className={styles.actionButton}
                onClick={onOpenCategories}
                disabled={busy}
              >
                <IconBookmark size={18} />
              </IconButton>

              <div className={styles.menuSlot}>
                <Menu
                  label={WORK_LABELS.more}
                  align="end"
                  triggerIcon={<IconMoreVertical size={18} />}
                  items={[
                    { id: 'edit', label: WORK_LABELS.edit, onSelect: onOpenEdit },
                    {
                      id: 'delete',
                      label: WORK_LABELS.deleteWork,
                      onSelect: onRequestDelete,
                      danger: true,
                    },
                  ]}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
