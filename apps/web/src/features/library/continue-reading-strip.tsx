import { memo, useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { displayCoverKey } from '@estante/shared';
import { readerPath, workPath } from '../../app/routes';
import { LIBRARY_LABELS } from '../../constants/labels';
import { IconButton, ProgressBar } from '../../ui';
import { formatPosition } from '../activity/format-position';
import { WorkCover } from '../covers/work-cover';
import { IconChevronLeft, IconChevronRight, IconPlay } from './library-icons';
import type { LibraryEntry } from './queries';
import styles from './continue-reading-strip.module.css';

export interface ContinueReadingStripProps {
  entries: LibraryEntry[];
}

interface Edges {
  overflow: boolean;
  atStart: boolean;
  atEnd: boolean;
}

const NO_OVERFLOW: Edges = { overflow: false, atStart: true, atEnd: true };

export const ContinueReadingStrip = memo(function ContinueReadingStrip({
  entries,
}: ContinueReadingStripProps): ReactElement | null {
  const headingId = useId();
  const trackRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<Edges>(NO_OVERFLOW);

  const measure = useCallback((): void => {
    const track = trackRef.current;
    if (!track) return;
    // A pixel of slack: positions are fractional under browser zoom.
    const next: Edges = {
      overflow: track.scrollWidth - track.clientWidth > 1,
      atStart: track.scrollLeft <= 1,
      atEnd: track.scrollLeft + track.clientWidth >= track.scrollWidth - 1,
    };
    setEdges((prev) =>
      prev.overflow === next.overflow && prev.atStart === next.atStart && prev.atEnd === next.atEnd
        ? prev
        : next,
    );
  }, []);

  useLayoutEffect(() => {
    measure();
    const track = trackRef.current;
    const observer =
      track && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined;
    if (track) observer?.observe(track);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure, entries.length]);

  function scrollByPage(direction: -1 | 1): void {
    const track = trackRef.current;
    if (!track) return;
    const smooth = window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches === true;
    track.scrollBy({ left: direction * track.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
  }

  if (entries.length === 0) {
    return null;
  }

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <div className={styles.header}>
        <h2 id={headingId} className={styles.heading}>
          {LIBRARY_LABELS.continueReading}
        </h2>

        {edges.overflow ? (
          // `aria-disabled` rather than `disabled`: the focus stays on the arrow at the end.
          <div className={styles.arrows}>
            <IconButton
              label={LIBRARY_LABELS.previousWorks}
              className={styles.arrow}
              aria-disabled={edges.atStart}
              onClick={() => {
                if (!edges.atStart) scrollByPage(-1);
              }}
            >
              <IconChevronLeft />
            </IconButton>
            <IconButton
              label={LIBRARY_LABELS.nextWorks}
              className={styles.arrow}
              aria-disabled={edges.atEnd}
              onClick={() => {
                if (!edges.atEnd) scrollByPage(1);
              }}
            >
              <IconChevronRight />
            </IconButton>
          </div>
        ) : null}
      </div>

      <div ref={trackRef} className={styles.track} onScroll={measure}>
        {entries.map((entry) => {
          const position = formatPosition({
            file: entry.current.file,
            progress: entry.currentProgress,
            fileCount: entry.fileCount,
            workTitle: entry.work.title,
            style: 'card',
          });

          return (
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
                  {position !== '' ? <span className={styles.position}>{position}</span> : null}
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
                <IconPlay size={18} />
              </Link>
            </article>
          );
        })}
      </div>
    </section>
  );
});
