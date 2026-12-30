/**
 * The one wait of the reader (spec 12): route, lazy chunk and document opening share this screen,
 * which covers the engine while it opens underneath.
 */
import { useEffect, useState } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { Link } from 'react-router';
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import { workPath } from '../../app/routes';
import { LANDSCAPE_QUERY, useMediaQuery, useReaderLayout } from '../../app/use-media-query';
import { LOADING_LABELS, READER_ERROR_LABELS } from '../../constants/labels';
import { useAppSettings, type ReaderSession } from '../../data/repos';
import { IconArrowLeft, Skeleton, SkeletonScreen } from '../../ui';
import { backdropOf } from './reader-backdrop';
import styles from './reader-loading.module.css';
import { knownProgressBar } from './shared/controls-placement';
import { IconChevronLeft } from './shared/reader-icons';
import { PROGRESS_BAR_BOTTOM_INSET, PROGRESS_BAR_HIT_SIZE } from './shared/use-reader-chrome';
import { SPREAD_GAP_PX } from './visual/page-size';
import { shownMode } from './visual/reader-options';

const MINIMUM_SHAPE_MS = 300;

/**
 * Whether the page shape still has to stay: 300 ms from the moment it appears. The shape needs the
 * session, so it can appear long after the chip, whose own minimum is then already served.
 */
export function useShapeHold(onScreen: boolean): boolean {
  const [phase, setPhase] = useState<'absent' | 'holding' | 'served'>('absent');

  // Adjusted while rendering: the hold starts in the same commit that draws the shape.
  if (onScreen && phase === 'absent') setPhase('holding');
  if (!onScreen && phase === 'served') setPhase('absent');

  useEffect(() => {
    if (phase !== 'holding') return;
    const timer = window.setTimeout(() => setPhase('served'), MINIMUM_SHAPE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  return phase === 'holding';
}

/** Four paragraphs of four lines, the last one short. */
const PARAGRAPHS = [0, 1, 2, 3];
const LINE_WIDTHS = ['100%', '97%', '99%', '62%'];

function PageBlocks(): ReactElement {
  return (
    <>
      <Skeleton className={styles.blockTall} />
      <span className={styles.blockRow}>
        <Skeleton className={styles.block} />
        <Skeleton className={styles.block} />
      </span>
      <Skeleton className={styles.blockWide} />
    </>
  );
}

function TextShape({ session }: { session: ReaderSession }): ReactElement {
  const text = session.readerSettings?.text ?? DEFAULT_READER_SETTINGS.text;
  return (
    <div
      className={styles.text}
      style={{ maxWidth: `${text.columnWidthCh}ch`, fontSize: `${text.fontSize}%` }}
    >
      <Skeleton width="70%" height={26} radius={8} />
      {PARAGRAPHS.map((paragraph) => (
        <div key={paragraph} className={styles.paragraph}>
          {LINE_WIDTHS.map((width) => (
            <Skeleton key={width} width={width} height={14} radius={7} />
          ))}
        </div>
      ))}
    </div>
  );
}

function PageShape({
  className,
  width,
}: {
  className: string | undefined;
  /** The column width the person chose for the long strip. */
  width?: string;
}): ReactElement {
  return (
    <div
      className={`${styles.page} ${className}`}
      style={width === undefined ? undefined : { width, maxWidth: 'none' }}
      data-testid="page-shape"
    >
      <PageBlocks />
    </div>
  );
}

/** The page panels: the same boxes the reader will give the real pages. */
function PageShapes({ session }: { session: ReaderSession }): ReactElement {
  const canShowDouble = useMediaQuery(LANDSCAPE_QUERY);
  if (session.file.format === 'pdf') return <PageShape className={styles.pagePdf} />;

  const visual = session.readerSettings?.visual ?? DEFAULT_READER_SETTINGS.visual;
  const mode = shownMode(visual.mode, canShowDouble);
  // The size of the image is not known yet: `original` takes the shape of `screen`.
  const fitsWidth = visual.fit === 'width';

  if (mode === 'longStrip') {
    const chosen = visual.fit === 'original' ? null : visual.stripWidth;
    return (
      <PageShape
        className={fitsWidth ? styles.pageStripWidth : styles.pageStripScreen}
        width={chosen === null ? undefined : `${chosen}%`}
      />
    );
  }
  if (mode === 'double') {
    const className = fitsWidth ? styles.pageDoubleWidth : styles.pageDoubleScreen;
    return (
      <>
        <PageShape className={className} />
        <PageShape className={className} />
      </>
    );
  }
  return <PageShape className={fitsWidth ? styles.pageWidth : styles.pageScreen} />;
}

export interface ReaderLoadingProps {
  /** `undefined` while the session is being read. */
  session: ReaderSession | null | undefined;
  /** The wait passed 200 ms: draw the skeleton, not only the static parts. */
  show: boolean;
}

const VISUAL_BACK_VARS = {
  '--top-bar-offset': `${PROGRESS_BAR_BOTTOM_INSET}px`,
  '--side-bar-offset': `${PROGRESS_BAR_HIT_SIZE + 8}px`,
} as CSSProperties;

export function ReaderLoading({ session, show }: ReaderLoadingProps): ReactElement {
  const layout = useReaderLayout();
  const appSettings = useAppSettings();
  const backdrop = backdropOf(session);
  const label = session ? LOADING_LABELS.opening(session.file.label) : LOADING_LABELS.openingFile;
  const isVisual = session?.file.format === 'cbz';
  const barPosition = isVisual
    ? knownProgressBar(session.readerSettings?.visual.progressBar ?? null, appSettings)
    : null;
  const isPhoneLandscape = layout === 'phone-landscape';

  return (
    <div
      className={[styles.overlay, backdrop.className].filter(Boolean).join(' ')}
      style={backdrop.backgroundColor ? { backgroundColor: backdrop.backgroundColor } : undefined}
      data-background={backdrop.background}
      data-testid="reader-loading"
    >
      <SkeletonScreen label={label} className={styles.screen}>
        {session ? (
          isVisual ? (
            <Link
              to={workPath(session.work.id)}
              className={
                isPhoneLandscape
                  ? `${styles.backVisual} ${styles.backVisualIconOnly}`
                  : styles.backVisual
              }
              style={VISUAL_BACK_VARS}
              data-layout={layout}
              data-bar={barPosition ?? undefined}
              data-has-chapters={session.files.length > 1 ? 'true' : undefined}
              aria-label={isPhoneLandscape ? READER_ERROR_LABELS.backToWork : undefined}
            >
              <IconChevronLeft size={18} />
              {!isPhoneLandscape ? (
                <>
                  <span className="visually-hidden">{READER_ERROR_LABELS.backToWork}: </span>
                  <span className={styles.backTitle}>{session.work.title}</span>
                </>
              ) : null}
            </Link>
          ) : (
            <Link to={workPath(session.work.id)} className={styles.back}>
              <IconArrowLeft size={18} />
              <span className="visually-hidden">{READER_ERROR_LABELS.backToWork}</span>
              <span className={styles.backTitle}>{session.work.title}</span>
            </Link>
          )
        ) : null}
        {show ? (
          <>
            <p className={styles.chip} aria-hidden="true">
              <span className={styles.spinner} />
              <span className={styles.chipText}>{label}</span>
            </p>
            {session ? (
              <div
                className={styles.shape}
                style={{ columnGap: SPREAD_GAP_PX }}
                data-theme={backdrop.theme}
              >
                {session.file.format === 'epub' ? (
                  <TextShape session={session} />
                ) : (
                  <PageShapes session={session} />
                )}
              </div>
            ) : null}
          </>
        ) : null}
      </SkeletonScreen>
    </div>
  );
}
