import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import {
  displayCoverKey,
  resolveCurrentWorkFile,
  type Progress,
  type Work,
  type WorkFile,
} from '@estante/shared';
import { readerPath } from '../../app/routes';
import { KIND_SINGULAR_LABELS, WORK_LABELS, WORK_STATUS_LABELS } from '../../constants/labels';
import {
  IconButton,
  IconClose,
  IconGlobe,
  IconInfo,
  IconSearch,
  Menu,
  Pill,
  type MenuItem,
  type PillTone,
} from '../../ui';
import { useCoverUrl } from '../covers/use-cover-url';
import { WorkCover } from '../covers/work-cover';
import { useMenuTriggerFocus } from './use-menu-trigger-focus';
import {
  IconBookmark,
  IconEdit,
  IconMoreVertical,
  IconPlay,
  IconReread,
  IconSliders,
} from './work-icons';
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
  onOpenFileDetails?: () => void;
  onOpenMetadata?: () => void;
  onRequestDelete: () => void;
}

const STATUS_TONES: Record<NonNullable<Work['status']>, PillTone> = {
  ongoing: 'success',
  hiatus: 'warning',
  cancelled: 'danger',
  completed: 'neutral',
};

function getDisplayAltTitles(work: Work): string[] {
  const mainTitle = work.title.trim().toLocaleLowerCase();
  const seen = new Set<string>([mainTitle]);
  const result: string[] = [];

  for (const raw of work.altTitles) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) continue;
    const key = trimmed.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }

  return result;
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
  onOpenFileDetails,
  onOpenMetadata,
  onRequestDelete,
}: WorkHeroProps): ReactElement {
  const { slotRef: menuSlotRef, withTriggerFocus } = useMenuTriggerFocus();
  const coverKey = displayCoverKey(work);
  const bannerUrl = useCoverUrl(coverKey);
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
  const altTitles = useMemo(() => getDisplayAltTitles(work), [work]);

  const hasSynopsis = (work.description?.trim().length ?? 0) > 0;
  const canSearchMetadata =
    (work.kind === 'manga' || work.kind === 'comic') && onOpenMetadata !== undefined;

  const menuItems: MenuItem[] = [
    {
      id: 'edit',
      label: WORK_LABELS.edit,
      icon: <IconEdit size={18} />,
      onSelect: withTriggerFocus(onOpenEdit),
    },
  ];

  if (onOpenFileDetails !== undefined) {
    menuItems.push({
      id: 'file-details',
      label: WORK_LABELS.fileDetails,
      icon: <IconInfo size={18} />,
      onSelect: withTriggerFocus(onOpenFileDetails),
    });
  }

  if (canSearchMetadata) {
    menuItems.push({
      id: 'metadata',
      label: hasSynopsis ? WORK_LABELS.swapMetadata : WORK_LABELS.searchMetadata,
      icon: <IconSearch size={18} />,
      onSelect: withTriggerFocus(onOpenMetadata),
    });
  }

  menuItems.push({
    id: 'delete',
    label: WORK_LABELS.deleteWork,
    icon: <IconClose size={18} />,
    onSelect: withTriggerFocus(onRequestDelete),
    danger: true,
    separatorBefore: true,
  });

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
          <WorkCover coverKey={coverKey} title={work.title} size="lg" className={styles.cover} />
        </div>

        <div className={styles.meta}>
          <div className={styles.badges}>
            <Pill tone="neutral" className={styles.metaPill}>
              {KIND_SINGULAR_LABELS[work.kind]}
            </Pill>
            {work.year !== null ? (
              <Pill tone="neutral" className={styles.metaPill}>
                {work.year}
              </Pill>
            ) : null}
            {work.status !== null ? (
              <Pill tone={STATUS_TONES[work.status]} className={styles.statusPill}>
                {WORK_STATUS_LABELS[work.status]}
              </Pill>
            ) : null}
          </div>

          <h1 className={styles.title}>{work.title}</h1>

          {work.authors.length > 0 ? (
            <p className={styles.authors}>{work.authors.join(', ')}</p>
          ) : null}

          {altTitles.length > 0 ? (
            <p className={styles.altTitles}>
              <IconGlobe size={15} className={styles.altTitlesIcon} />
              <span className="visually-hidden">{WORK_LABELS.altTitles}: </span>
              <span className={styles.altTitlesText}>{altTitles.join(' / ')}</span>
            </p>
          ) : null}
        </div>

        <div className={styles.actions}>
          {current !== null ? (
            <Link
              to={readerPath(current.file.id)}
              className={
                current.mode === 'continue' ? `${styles.cta} ${styles.ctaContinue}` : styles.cta
              }
            >
              {current.mode === 'continue' ? (
                <>
                  <span className={styles.ctaMain}>
                    <IconPlay size={16} />
                    <span>{WORK_LABELS.continueShort}</span>
                  </span>{' '}
                  <span className={styles.ctaFile}>{current.file.label}</span>
                </>
              ) : (
                <>
                  {current.mode === 'reread' ? <IconReread size={16} /> : <IconPlay size={16} />}
                  <span>{current.mode === 'start' ? WORK_LABELS.start : WORK_LABELS.reread}</span>
                </>
              )}
            </Link>
          ) : null}

          <div className={styles.secondaryActions}>
            <button
              type="button"
              className={styles.categoriesButton}
              onClick={onOpenCategories}
              disabled={busy}
            >
              <IconBookmark size={16} />
              <span>{WORK_LABELS.categories}</span>
            </button>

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

            <div ref={menuSlotRef} className={styles.menuSlot}>
              <Menu
                label={WORK_LABELS.more}
                align="end"
                triggerIcon={<IconMoreVertical size={18} />}
                items={menuItems}
                sheet={{
                  title: work.title,
                  subtitle: work.authors.join(', ') || undefined,
                  media: <WorkCover coverKey={coverKey} title={work.title} size="sm" />,
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
