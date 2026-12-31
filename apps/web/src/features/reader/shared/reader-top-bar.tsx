import { createContext, useContext } from 'react';
import type { CSSProperties, MouseEvent, PointerEvent, ReactElement, ReactNode } from 'react';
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
  layout: ReaderLayout;
  barPosition: ProgressBarPosition | null;
  /** What this reader shows on the right. */
  trailing?: ReactNode;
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
  layout,
  barPosition,
  trailing,
}: ReaderTopBarProps): ReactElement {
  const isPhoneLandscape = layout === 'phone-landscape';
  const hasTrailing = trailing !== undefined && trailing !== null && trailing !== false;

  return (
    <div
      className={styles.row}
      style={TOP_BAR_VARS}
      data-layout={layout}
      data-bar={barPosition ?? undefined}
      // The title leaves room for what is on the right.
      data-has-chapters={hasTrailing ? 'true' : undefined}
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

      {trailing}
    </div>
  );
}

/** A link to go to, or a button. `href: null` and `disabled` are a disabled button. */
export interface StepTarget {
  label: string;
  href?: string | null;
  onPress?: () => void;
  disabled?: boolean;
}

/** Without arrows around it, the button in the middle has its own side padding. */
const AloneContext = createContext(false);

function StepArrow({ target, icon }: { target: StepTarget; icon: ReactNode }): ReactElement {
  const { label, href, onPress, disabled = false } = target;
  if (typeof href === 'string' && !disabled) {
    return (
      <Link to={href} className={styles.arrow} aria-label={label}>
        {icon}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={styles.arrow}
      aria-label={label}
      disabled={disabled || href === null}
      onClick={onPress}
    >
      {icon}
    </button>
  );
}

export interface ReaderTopStepperProps {
  layout: ReaderLayout;
  previous: StepTarget | null;
  next: StepTarget | null;
  children: ReactNode;
}

/** A pill with arrows around its content. No arrows on a standing phone. */
export function ReaderTopStepper({
  layout,
  previous,
  next,
  children,
}: ReaderTopStepperProps): ReactElement {
  const showArrows = layout !== 'phone';
  return (
    <div className={styles.chaptersPill} onPointerDown={stopEvent} onClick={stopEvent}>
      {showArrows && previous !== null ? (
        <StepArrow target={previous} icon={<IconChevronLeft size={18} />} />
      ) : null}
      <AloneContext value={!showArrows || (previous === null && next === null)}>
        {children}
      </AloneContext>
      {showArrows && next !== null ? (
        <StepArrow target={next} icon={<IconChevronRight size={18} />} />
      ) : null}
    </div>
  );
}

export interface ReaderTopButtonProps {
  /** Accessible name. */
  name: string;
  /** Whether the list it opens is open. */
  expanded: boolean;
  onPress(): void;
  /** May be cut with an ellipsis. */
  main?: string;
  /** Never cut. */
  suffix?: string;
}

/** The text in the middle of a stepper that opens a list. */
export function ReaderTopButton({
  name,
  expanded,
  onPress,
  main,
  suffix,
}: ReaderTopButtonProps): ReactElement {
  const alone = useContext(AloneContext);
  const className = [
    styles.chapterButton,
    alone ? styles.chapterButtonStandalone : undefined,
    main === undefined ? styles.chapterButtonBare : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={className}
      aria-label={name}
      aria-expanded={expanded}
      onClick={onPress}
    >
      {main !== undefined ? <span className={styles.chapterLabel}>{main}</span> : null}
      {main !== undefined && suffix !== undefined ? ' ' : null}
      {suffix !== undefined ? <span className={styles.chapterSuffix}>{suffix}</span> : null}
    </button>
  );
}

/** A pill that only says something, with nothing to press. It goes straight in `trailing`. */
export function ReaderTopText({ children }: { children: ReactNode }): ReactElement {
  return (
    <div
      className={`${styles.chaptersPill} ${styles.textPill}`}
      onPointerDown={stopEvent}
      onClick={stopEvent}
    >
      {children}
    </div>
  );
}

export interface ReaderChaptersStepperProps {
  layout: ReaderLayout;
  chapters: ChapterLabels;
  previousFileHref: string | null;
  nextFileHref: string | null;
  open: boolean;
  onOpen: () => void;
}

/** The files of a work on the top: "‹ Cap. 4 / 5 ›". */
export function ReaderChaptersStepper({
  layout,
  chapters,
  previousFileHref,
  nextFileHref,
  open,
  onOpen,
}: ReaderChaptersStepperProps): ReactElement {
  const volumes = chapters.noun === 'volumes';
  return (
    <ReaderTopStepper
      layout={layout}
      previous={{
        label: volumes
          ? READER_CONTROLS_LABELS.previousVolume
          : READER_CONTROLS_LABELS.previousChapter,
        href: previousFileHref,
      }}
      next={{
        label: volumes ? READER_CONTROLS_LABELS.nextVolume : READER_CONTROLS_LABELS.nextChapter,
        href: nextFileHref,
      }}
    >
      <ReaderTopButton
        name={READER_CONTROLS_LABELS.openChapters(chapters.text)}
        expanded={open}
        onPress={onOpen}
        main={chapters.label}
        suffix={chapters.format === 'total' ? chapters.suffix : `\u00B7 ${chapters.suffix}`}
      />
    </ReaderTopStepper>
  );
}
