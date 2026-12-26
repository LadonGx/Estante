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

/** Matches the 4-line `-webkit-line-clamp` of `SynopsisCard`. */
const SYNOPSIS_LINE_WIDTHS = ['100%', '98%', '94%', '72%'] as const;

const FILE_ROW_WIDTHS = ['54%', '48%', '62%', '44%', '56%'] as const;

const DETAIL_ROWS = [
  { labelWidth: 40, valueWidth: 58 },
  { labelWidth: 46, valueWidth: 104 },
  { labelWidth: 64, valueWidth: 32 },
  { labelWidth: 92, valueWidth: 68 },
] as const;

/**
 * Placeholder of `/obra/:workId` while `useWorkDetails` loads past the delay. Reuses the real
 * containers, spacing and card styles of today's layout (assuming a work with a clamped synopsis)
 * so the swap causes no layout shift. Static section headings (`Sinopse`, `Detalhes`) render at
 * once; data-dependent headings (files) stay decorative skeletons.
 */
export function WorkSkeleton(): ReactElement {
  return (
    <SkeletonScreen label={LOADING_LABELS.work} className={pageStyles.page}>
      <h1 className="visually-hidden">Obra</h1>

      <div className={heroStyles.hero} aria-hidden="true">
        <div className={heroStyles.banner}>
          <div className={heroStyles.bannerFallback} />
          <div className={heroStyles.bannerScrim} />
        </div>

        <div className={heroStyles.content}>
          <div className={heroStyles.coverSlot}>
            <Skeleton className={styles.cover} />
          </div>

          <div className={heroStyles.meta}>
            <div className={heroStyles.badges}>
              <Skeleton width={64} className={styles.badgePill} />
              <Skeleton width={52} className={styles.badgePill} />
            </div>

            <Skeleton className={styles.title} />
            <Skeleton className={styles.authors} />

            <div className={heroStyles.actions}>
              <Skeleton className={styles.cta} />
              <div className={heroStyles.iconActions}>
                <Skeleton className={styles.iconButton} />
                <Skeleton className={styles.iconButton} />
                <Skeleton className={styles.iconButton} />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className={pageStyles.columns}>
        <div className={pageStyles.mainColumn}>
          <section className={synopsisStyles.card}>
            <h2 className={synopsisStyles.heading}>{WORK_LABELS.synopsis}</h2>
            <div className={`${synopsisStyles.text} ${styles.synopsisLines}`} aria-hidden="true">
              {SYNOPSIS_LINE_WIDTHS.map((width, index) => (
                <span key={index} className={styles.synopsisLineRow}>
                  <Skeleton width={width} className={styles.synopsisLine} />
                </span>
              ))}
            </div>
            <span
              className={`${synopsisStyles.toggle} ${styles.synopsisToggle}`}
              aria-hidden="true"
            >
              <Skeleton width={84} className={styles.synopsisToggleBar} />
            </span>
          </section>

          <div className={fileListStyles.section} aria-hidden="true">
            <div className={fileListStyles.toolbar}>
              <div className={fileListStyles.toolbarLeft}>
                <span className={`${fileListStyles.heading} ${styles.filesHeadingSlot}`}>
                  <Skeleton width={92} className={styles.filesHeadingBar} />
                </span>
                <Skeleton className={styles.filterPill} />
              </div>
              <div className={fileListStyles.toolbarRight}>
                <Skeleton className={styles.sortButton} />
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

        <aside className={pageStyles.sideColumn}>
          <section className={detailsStyles.card}>
            <h2 className={detailsStyles.heading}>{WORK_LABELS.details}</h2>
            <div className={detailsStyles.list} aria-hidden="true">
              {DETAIL_ROWS.map((row, index) => (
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
        </aside>
      </div>
    </SkeletonScreen>
  );
}
