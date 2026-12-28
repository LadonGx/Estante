import type { ReactElement } from 'react';
import { LOADING_LABELS, WORK_LABELS } from '../../constants/labels';
import { Skeleton, SkeletonScreen } from '../../ui';
import fileListStyles from './file-list.module.css';
import fileRowStyles from './file-row.module.css';
import synopsisStyles from './synopsis-card.module.css';
import detailsStyles from './work-details-card.module.css';
import heroStyles from './work-hero.module.css';
import pageStyles from './work-page.module.css';
import styles from './work-skeleton.module.css';

/** Matches the 3-line `-webkit-line-clamp` of `SynopsisCard`. */
const SYNOPSIS_LINE_WIDTHS = ['100%', '96%', '74%'] as const;

const FILE_ROW_WIDTHS = ['52%', '46%', '60%', '48%', '54%'] as const;

const GENRE_PILL_WIDTHS = [74, 68, 82] as const;

const SHELF_ROWS = [
  { labelWidth: 44, valueWidth: 112 },
  { labelWidth: 62, valueWidth: 68 },
  { labelWidth: 92, valueWidth: 80 },
] as const;

/**
 * Placeholder of `/obra/:workId` while `useWorkDetails` loads past the delay. Reuses the real
 * containers, spacing and shared synopsis minimum height of the new layout so the swap keeps CLS
 * below 0.02 both with a synopsis and with the missing-synopsis notice.
 */
export function WorkSkeleton(): ReactElement {
  const barState = typeof IntersectionObserver === 'function' ? 'top' : 'scrolled';

  return (
    <SkeletonScreen label={LOADING_LABELS.work} className={pageStyles.page}>
      <h1 className="visually-hidden">Obra</h1>

      <div className={heroStyles.banner} data-work-page={barState} aria-hidden="true">
        <div className={heroStyles.bannerFallback} />
        <div className={heroStyles.bannerScrim} />
      </div>

      <div className={pageStyles.topRow} aria-hidden="true">
        <span className={styles.backSlot}>
          <Skeleton width={88} className={styles.backBar} />
        </span>
      </div>

      <div className={pageStyles.columns}>
        <div className={pageStyles.mainColumn}>
          <div className={heroStyles.hero} aria-hidden="true">
            <div className={heroStyles.content}>
              <div className={heroStyles.coverSlot}>
                <Skeleton className={styles.cover} />
              </div>

              <div className={heroStyles.meta}>
                <div className={heroStyles.badges}>
                  <Skeleton width={64} className={styles.badgePill} />
                  <Skeleton width={50} className={styles.badgePill} />
                  <Skeleton width={116} className={styles.badgePill} />
                </div>

                <Skeleton className={styles.title} />
                <Skeleton className={styles.authors} />
              </div>

              <div className={heroStyles.actions}>
                <Skeleton className={styles.cta} />
                <div className={heroStyles.secondaryActions}>
                  <Skeleton className={styles.categoriesButton} />
                  <Skeleton className={styles.iconButton} />
                  <Skeleton className={styles.iconButton} />
                </div>
              </div>
            </div>
          </div>

          <section className={synopsisStyles.synopsis} aria-hidden="true">
            <div className={`${synopsisStyles.text} ${styles.synopsisLines}`}>
              {SYNOPSIS_LINE_WIDTHS.map((width, index) => (
                <span key={index} className={styles.synopsisLineRow}>
                  <Skeleton width={width} className={styles.synopsisLine} />
                </span>
              ))}
            </div>
            <span className={`${synopsisStyles.toggle} ${styles.synopsisToggle}`}>
              <Skeleton width={86} className={styles.synopsisToggleBar} />
            </span>
          </section>

          <div className={fileListStyles.section} aria-hidden="true">
            <div className={fileListStyles.header}>
              <span className={styles.filesHeadingSlot}>
                <Skeleton width={112} className={styles.filesHeadingBar} />
              </span>
            </div>

            <div className={fileListStyles.panel}>
              <div className={fileListStyles.toolbar}>
                <Skeleton className={styles.filterPill} />
                <div className={fileListStyles.toolbarRight}>
                  <Skeleton className={styles.searchPill} />
                  <Skeleton className={styles.iconButton} />
                  <Skeleton className={styles.selectButton} />
                </div>
              </div>

              <div className={fileListStyles.list}>
                {FILE_ROW_WIDTHS.map((width, index) => (
                  <div key={index} className={`${fileRowStyles.row} ${styles.skeletonRow}`}>
                    <div className={fileRowStyles.link}>
                      <div className={fileRowStyles.text}>
                        <Skeleton width={width} className={styles.rowLabel} />
                      </div>
                      <div className={fileRowStyles.state}>
                        <Skeleton className={styles.rowState} />
                      </div>
                    </div>
                    <div className={styles.rowMenuSlot} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <aside className={pageStyles.sideColumn}>
          <div className={detailsStyles.column}>
            <div className={detailsStyles.block} aria-hidden="true">
              <Skeleton width={72} className={styles.sideHeadingBar} />
              <div className={detailsStyles.pills}>
                {GENRE_PILL_WIDTHS.map((width, index) => (
                  <Skeleton key={index} width={width} className={styles.tagPill} />
                ))}
              </div>
            </div>

            <section className={detailsStyles.block}>
              <h2 className={detailsStyles.heading}>{WORK_LABELS.onYourShelf}</h2>
              <div className={detailsStyles.list} aria-hidden="true">
                {SHELF_ROWS.map((row, index) => (
                  <div key={index} className={detailsStyles.row}>
                    <span className={`${detailsStyles.label} ${styles.detailCell}`}>
                      <Skeleton width={row.labelWidth} className={styles.detailBar} />
                    </span>
                    <span className={`${detailsStyles.value} ${styles.detailCell}`}>
                      <Skeleton width={row.valueWidth} className={styles.detailBar} />
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </aside>
      </div>
    </SkeletonScreen>
  );
}
