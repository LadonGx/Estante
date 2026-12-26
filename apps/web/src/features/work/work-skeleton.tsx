import type { ReactElement } from 'react';
import { FILE_LIST_LABELS, LOADING_LABELS, WORK_LABELS } from '../../constants/labels';
import { Skeleton, SkeletonScreen } from '../../ui';
import fileListStyles from './file-list.module.css';
import fileRowStyles from './file-row.module.css';
import synopsisStyles from './synopsis-card.module.css';
import detailsStyles from './work-details-card.module.css';
import heroStyles from './work-hero.module.css';
import pageStyles from './work-page.module.css';
import styles from './work-skeleton.module.css';

const FILE_ROW_WIDTHS = ['54%', '48%', '62%', '44%', '56%'] as const;

const DETAIL_ROWS = [
  { labelWidth: 40, valueWidth: 58 },
  { labelWidth: 46, valueWidth: 104 },
  { labelWidth: 64, valueWidth: 32 },
  { labelWidth: 92, valueWidth: 68 },
] as const;

/**
 * Placeholder of `/obra/:workId` while `useWorkDetails` loads past the delay. Reuses the real
 * containers, spacing and card styles of today's layout (assuming a work with a synopsis) so the
 * swap causes no layout shift. Static section titles render at once and are not skeletons.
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
            <div className={styles.synopsisLines} aria-hidden="true">
              <Skeleton width="100%" className={styles.synopsisLine} />
              <Skeleton width="96%" className={styles.synopsisLine} />
              <Skeleton width="74%" className={styles.synopsisLine} />
            </div>
          </section>

          <section className={fileListStyles.section}>
            <div className={fileListStyles.toolbar}>
              <div className={fileListStyles.toolbarLeft}>
                <h2 className={fileListStyles.heading}>{FILE_LIST_LABELS.files}</h2>
                <Skeleton className={styles.filterPill} />
              </div>
              <div className={fileListStyles.toolbarRight} aria-hidden="true">
                <Skeleton className={styles.sortButton} />
                <Skeleton className={styles.selectButton} />
              </div>
            </div>

            <div className={fileListStyles.list} aria-hidden="true">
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
          </section>
        </div>

        <aside className={pageStyles.sideColumn}>
          <section className={detailsStyles.card}>
            <h2 className={detailsStyles.heading}>{WORK_LABELS.details}</h2>
            <div className={detailsStyles.list} aria-hidden="true">
              {DETAIL_ROWS.map((row, index) => (
                <div key={index} className={detailsStyles.row}>
                  <Skeleton width={row.labelWidth} className={styles.detailText} />
                  <Skeleton width={row.valueWidth} className={styles.detailText} />
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </SkeletonScreen>
  );
}
