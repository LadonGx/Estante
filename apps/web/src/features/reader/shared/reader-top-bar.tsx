import type { CSSProperties, MouseEvent, PointerEvent, ReactElement } from 'react';
import { Link } from 'react-router';
import type { ProgressBarPosition } from '@estante/shared';
import type { ReaderLayout } from '../../../app/use-media-query';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import type { ChapterLabels } from './chapter-label';
import { IconChevronLeft, IconChevronRight } from './reader-icons';
import { PROGRESS_BAR_BOTTOM_INSET, PROGRESS_BAR_HIT_SIZE } from './use-reader-chrome';
import styles from './reader-top-bar.module.css';

export interface ReaderTopBarProps {
  workHref: string;
  workTitle: string;
  chapters: ChapterLabels | null;
  previousFileHref: string | null;
  nextFileHref: string | null;
  layout: ReaderLayout;
  barPosition: ProgressBarPosition | null;
  chaptersOpen: boolean;
  onOpenChapters: () => void;
}

const TOP_BAR_VARS = {
  '--top-bar-offset': `${PROGRESS_BAR_BOTTOM_INSET}px`,
  '--side-bar-offset': `${PROGRESS_BAR_HIT_SIZE + 8}px`,
} as CSSProperties;

function stopEvent(event: MouseEvent | PointerEvent): void {
  event.stopPropagation();
}

export function ReaderTopBar({
  workHref,
  workTitle,
  chapters,
  previousFileHref,
  nextFileHref,
  layout,
  barPosition,
  chaptersOpen,
  onOpenChapters,
}: ReaderTopBarProps): ReactElement {
  const isPhone = layout === 'phone';
  const isPhoneLandscape = layout === 'phone-landscape';
  const showArrows = !isPhone;

  const previousLabel =
    chapters?.noun === 'volumes'
      ? READER_CONTROLS_LABELS.previousVolume
      : READER_CONTROLS_LABELS.previousChapter;
  const nextLabel =
    chapters?.noun === 'volumes'
      ? READER_CONTROLS_LABELS.nextVolume
      : READER_CONTROLS_LABELS.nextChapter;

  return (
    <div
      className={styles.row}
      style={TOP_BAR_VARS}
      data-layout={layout}
      data-bar={barPosition ?? undefined}
      data-has-chapters={chapters !== null ? 'true' : undefined}
    >
      <Link
        to={workHref}
        className={isPhoneLandscape ? `${styles.backPill} ${styles.backIconOnly}` : styles.backPill}
        aria-label={isPhoneLandscape ? READER_CONTROLS_LABELS.backToWork : undefined}
        onPointerDown={stopEvent}
        onClick={stopEvent}
      >
        <IconChevronLeft size={18} className={styles.icon} />
        {!isPhoneLandscape ? (
          <>
            <span className="visually-hidden">{READER_CONTROLS_LABELS.backToWork}: </span>
            <span className={styles.workTitle}>{workTitle}</span>
          </>
        ) : null}
      </Link>

      {chapters !== null ? (
        <div className={styles.chaptersPill} onPointerDown={stopEvent} onClick={stopEvent}>
          {showArrows ? (
            previousFileHref !== null ? (
              <Link to={previousFileHref} className={styles.arrow} aria-label={previousLabel}>
                <IconChevronLeft size={18} />
              </Link>
            ) : (
              <button type="button" className={styles.arrow} aria-label={previousLabel} disabled>
                <IconChevronLeft size={18} />
              </button>
            )
          ) : null}

          <button
            type="button"
            className={
              showArrows
                ? styles.chapterButton
                : `${styles.chapterButton} ${styles.chapterButtonStandalone}`
            }
            aria-label={READER_CONTROLS_LABELS.openChapters(chapters.text)}
            aria-expanded={chaptersOpen}
            onClick={onOpenChapters}
          >
            <span className={styles.chapterLabel}>{chapters.label}</span>{' '}
            <span className={styles.chapterSuffix}>
              {chapters.format === 'total' ? chapters.suffix : `\u00B7 ${chapters.suffix}`}
            </span>
          </button>

          {showArrows ? (
            nextFileHref !== null ? (
              <Link to={nextFileHref} className={styles.arrow} aria-label={nextLabel}>
                <IconChevronRight size={18} />
              </Link>
            ) : (
              <button type="button" className={styles.arrow} aria-label={nextLabel} disabled>
                <IconChevronRight size={18} />
              </button>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
