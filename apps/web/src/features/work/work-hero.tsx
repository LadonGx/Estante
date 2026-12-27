import { useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { KIND_SINGULAR_LABELS, WORK_LABELS } from '../../constants/labels';
import { IconButton, Menu, Pill } from '../../ui';
import { useCoverUrl } from '../covers/use-cover-url';
import { WorkCover } from '../covers/work-cover';
import { IconBookmark, IconMoreVertical, IconPlay, IconReread, IconSliders } from './work-icons';
import { useMenuTriggerFocus } from './use-menu-trigger-focus';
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

function truncatePx(value: number): number {
  return Math.floor(Math.max(0, value) * 100) / 100;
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
  const { slotRef: menuSlotRef, withTriggerFocus } = useMenuTriggerFocus();
  const heroRef = useRef<HTMLElement>(null);
  const coverKey = displayCoverKey(work);
  const bannerUrl = useCoverUrl(coverKey);
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);
  const showBannerImage = bannerUrl !== null && failedBannerUrl !== bannerUrl;

  useLayoutEffect(() => {
    const hero = heroRef.current;
    if (!hero) return;
    const main = hero.closest('main');
    if (!main) return;

    const updateBleed = (): void => {
      const mainRect = main.getBoundingClientRect();
      const heroRect = hero.getBoundingClientRect();
      if (mainRect.width === 0 || heroRect.width === 0) return;

      const mainStyle = window.getComputedStyle(main);
      const paddingLeft = Number.parseFloat(mainStyle.paddingLeft) || 0;
      const paddingRight = Number.parseFloat(mainStyle.paddingRight) || 0;
      // In sidebar mode, main reserves --sidebar-width on the left in addition to --page-gap.
      const sidebarOffset = Math.max(0, paddingLeft - paddingRight);

      const leftBleed = truncatePx(heroRect.left - (mainRect.left + sidebarOffset));
      const rightBleed = truncatePx(mainRect.right - heroRect.right);

      // When the content column fills main's inner width (<= 1280px), pure CSS --page-gap suffices.
      if (Math.abs(leftBleed - paddingRight) < 0.5 && Math.abs(rightBleed - paddingRight) < 0.5) {
        hero.style.removeProperty('--hero-bleed-left');
        hero.style.removeProperty('--hero-bleed-right');
        return;
      }

      hero.style.setProperty('--hero-bleed-left', `${leftBleed}px`);
      hero.style.setProperty('--hero-bleed-right', `${rightBleed}px`);
    };

    updateBleed();

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateBleed) : null;
    observer?.observe(main);
    observer?.observe(hero);
    window.addEventListener('resize', updateBleed);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateBleed);
      hero.style.removeProperty('--hero-bleed-left');
      hero.style.removeProperty('--hero-bleed-right');
    };
  }, []);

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
    <header ref={heroRef} className={styles.hero}>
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

              <div ref={menuSlotRef} className={styles.menuSlot}>
                <Menu
                  label={WORK_LABELS.more}
                  align="end"
                  triggerIcon={<IconMoreVertical size={18} />}
                  items={[
                    { id: 'edit', label: WORK_LABELS.edit, onSelect: withTriggerFocus(onOpenEdit) },
                    {
                      id: 'delete',
                      label: WORK_LABELS.deleteWork,
                      onSelect: withTriggerFocus(onRequestDelete),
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
