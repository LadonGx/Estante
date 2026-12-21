import { Fragment, useId } from 'react';
import type { ReactElement } from 'react';
import { formatDayHeading, groupByLocalDay } from './dates';
import styles from './activity-list.module.css';

export interface ActivityListProps<T> {
  items: readonly T[];
  getKey: (item: T) => string;
  getIso: (item: T) => string;
  /** Injected clock: decides `Hoje` / `Ontem` and keeps the headings in sync with the rows. */
  now: Date;
  /** Renders the `<li>` row of an item; the list owns the `<ul>` and the day sections. */
  renderItem: (item: T) => ReactElement;
}

/**
 * Shared day-grouped list of the History and "Novos" pages: one labelled `<section>` per local
 * calendar day, with an `<h2>` heading and a single continuous list of rows.
 */
export function ActivityList<T>({
  items,
  getKey,
  getIso,
  now,
  renderItem,
}: ActivityListProps<T>): ReactElement {
  const baseId = useId();
  const groups = groupByLocalDay([...items], getIso);

  return (
    <div className={styles.groups}>
      {groups.map((group) => {
        const first = group.items[0];
        if (first === undefined) return null;
        const headingId = `${baseId}-${group.dayKey}`;

        return (
          <section key={group.dayKey} className={styles.group} aria-labelledby={headingId}>
            <h2 id={headingId} className={styles.dayHeading}>
              {formatDayHeading(getIso(first), now)}
            </h2>
            <ul className={styles.list}>
              {group.items.map((item) => (
                <Fragment key={getKey(item)}>{renderItem(item)}</Fragment>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
