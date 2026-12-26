import type { ReactElement } from 'react';
import { Skeleton } from '../../ui';
import styles from './activity-list.module.css';
import skeletonStyles from './activity-skeleton.module.css';

/** Two days with an average number of rows, matching the day-grouped activity layout. */
const SKELETON_GROUPS = [
  { rows: 4, headingWidth: 46 },
  { rows: 2, headingWidth: 62 },
] as const;

function ActivityRowSkeleton(): ReactElement {
  return (
    <div className={styles.row}>
      <div className={styles.link}>
        <span className={styles.coverSlot}>
          <Skeleton className={skeletonStyles.cover} />
        </span>
        <span className={styles.text}>
          <Skeleton width="58%" className={skeletonStyles.title} />
          <Skeleton width="34%" className={skeletonStyles.subtitle} />
        </span>
        <span className={styles.meta}>
          <Skeleton width={42} className={skeletonStyles.time} />
        </span>
      </div>
    </div>
  );
}

/** Day-grouped placeholder shared by the Novos and Histórico pages. */
export function ActivitySkeleton(): ReactElement {
  return (
    <div className={styles.groups} aria-hidden="true">
      {SKELETON_GROUPS.map((group, groupIndex) => (
        <div key={groupIndex} className={styles.group}>
          <Skeleton width={group.headingWidth} className={skeletonStyles.dayHeading} />
          <div className={styles.list}>
            {Array.from({ length: group.rows }, (_, index) => (
              <ActivityRowSkeleton key={index} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
