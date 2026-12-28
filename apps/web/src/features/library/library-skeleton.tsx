import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { DESKTOP_QUERY, useMediaQuery } from '../../app/use-media-query';
import { LIBRARY_LABELS, LOADING_LABELS, NAV_LABELS } from '../../constants/labels';
import { Skeleton, SkeletonScreen } from '../../ui';
import continueStyles from './continue-reading-strip.module.css';
import { computeGridLayout, FALLBACK_CONTAINER_WIDTH } from './library-grid';
import gridStyles from './library-grid.module.css';
import pageStyles from './library-page.module.css';
import tabsStyles from './library-tabs.module.css';
import toolbarStyles from './library-toolbar.module.css';
import { readLibrarySkeletonHint } from './skeleton-hint';
import cardStyles from './work-card.module.css';
import listRowStyles from './work-list-row.module.css';
import styles from './library-skeleton.module.css';

const CONTINUE_CARD_COUNT = 4;
const TAB_WIDTHS = [68, 68, 84, 56, 68, 64, 102] as const;
const GRID_ROW_COUNT_COMFORTABLE = 2;
const GRID_ROW_COUNT_COMPACT = 3;
const LIST_ROW_COUNT = 6;

export interface LibrarySkeletonProps {
  /** When a search is active in the URL, the continue-reading strip will not be shown. */
  hasSearch?: boolean;
}

/**
 * Placeholder of the Library screen while data and settings load past the delay. Reuses the real
 * layout containers and grid metrics so swapping in the loaded content causes no layout shift.
 */
export function LibrarySkeleton({ hasSearch = false }: LibrarySkeletonProps): ReactElement {
  const [hint] = useState(readLibrarySkeletonHint);
  const isWide = useMediaQuery(DESKTOP_QUERY);
  const gridContainerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(FALLBACK_CONTAINER_WIDTH);

  useLayoutEffect(() => {
    const node = gridContainerRef.current;
    if (!node) return;

    function measure(): void {
      const current = gridContainerRef.current;
      if (current && current.clientWidth > 0) {
        setContainerWidth((prev) => (prev === current.clientWidth ? prev : current.clientWidth));
      }
    }

    measure();

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(node);
    }

    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [hint.empty]);

  const layout = useMemo(
    () => computeGridLayout(containerWidth, hint.density),
    [containerWidth, hint.density],
  );

  if (hint.empty) {
    return <SkeletonScreen label={LOADING_LABELS.library} className={pageStyles.page} />;
  }

  const showContinue = hint.hasContinue && !hasSearch;
  const rowCount =
    hint.density === 'list'
      ? LIST_ROW_COUNT
      : hint.density === 'compact'
        ? GRID_ROW_COUNT_COMPACT
        : GRID_ROW_COUNT_COMFORTABLE;
  const totalHeight = rowCount * layout.rowHeight;

  return (
    <SkeletonScreen label={LOADING_LABELS.library} className={pageStyles.page}>
      {showContinue ? (
        <section className={continueStyles.section}>
          <div className={continueStyles.header}>
            <h2 className={continueStyles.heading}>{LIBRARY_LABELS.continueReading}</h2>
          </div>
          <div className={continueStyles.track} aria-hidden="true">
            {Array.from({ length: CONTINUE_CARD_COUNT }, (_, index) => (
              <div key={index} className={continueStyles.card}>
                <div className={continueStyles.workLink}>
                  <div className={continueStyles.coverSlot}>
                    <Skeleton className={styles.continueCover} />
                  </div>
                  <div className={continueStyles.meta}>
                    <Skeleton className={styles.continueTitle} />
                    <Skeleton className={styles.continueSub} />
                    <Skeleton className={styles.continueBar} />
                  </div>
                </div>
                <Skeleton className={styles.continuePlay} />
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <div className={tabsStyles.row} aria-hidden="true">
        <div className={tabsStyles.tabsTrack}>
          <div className={styles.pills}>
            {TAB_WIDTHS.map((width, index) => (
              <Skeleton key={index} width={width} className={styles.tabPill} />
            ))}
          </div>
        </div>
        <Skeleton className={styles.managePill} />
      </div>

      <div className={pageStyles.header} aria-hidden="true">
        <div className={pageStyles.titleGroup}>
          <span className={pageStyles.title}>{NAV_LABELS.library}</span>
          <Skeleton className={styles.count} />
        </div>
        <div className={toolbarStyles.toolbar}>
          {isWide ? (
            <>
              <Skeleton className={styles.sortSelect} />
              <Skeleton className={styles.density} />
            </>
          ) : (
            <Skeleton className={styles.optionsButton} />
          )}
        </div>
      </div>

      <div ref={gridContainerRef} className={gridStyles.container} aria-hidden="true">
        <div className={gridStyles.spacer} style={{ height: `${totalHeight}px` }}>
          {Array.from({ length: rowCount }, (_, rowIndex) => (
            <div
              key={rowIndex}
              className={gridStyles.virtualRow}
              style={{ transform: `translateY(${rowIndex * layout.rowHeight}px)` }}
            >
              {hint.density === 'list' ? (
                <div className={listRowStyles.row}>
                  <div className={listRowStyles.link}>
                    <div className={listRowStyles.coverSlot}>
                      <Skeleton className={styles.listCover} />
                    </div>
                    <div className={listRowStyles.body}>
                      <Skeleton className={styles.listTitle} />
                      <Skeleton className={styles.listAuthor} />
                      <Skeleton className={styles.listMeta} />
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  className={gridStyles.gridRow}
                  style={{
                    gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
                    gap: `${layout.gap}px`,
                  }}
                >
                  {Array.from({ length: layout.columns }, (_, colIndex) => (
                    <div
                      key={colIndex}
                      className={`${cardStyles.card} ${cardStyles[hint.density]}`}
                    >
                      <div className={cardStyles.link}>
                        <div className={cardStyles.coverFrame}>
                          <Skeleton className={styles.cardCover} />
                        </div>
                        <div className={`${cardStyles.text} ${styles.cardText}`}>
                          <Skeleton className={styles.cardLinePrimary} />
                          <Skeleton className={styles.cardLineSecondary} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </SkeletonScreen>
  );
}
