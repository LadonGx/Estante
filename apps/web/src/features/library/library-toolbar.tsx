import { useId } from 'react';
import type { ReactElement } from 'react';
import type { AppSettings } from '@estante/shared';
import { DENSITY_LABELS, LIBRARY_LABELS, SORT_LABELS } from '../../constants/labels';
import type { LibrarySort } from './queries';
import styles from './library-toolbar.module.css';

export type GridDensity = AppSettings['gridDensity'];

const DENSITY_OPTIONS: readonly GridDensity[] = ['comfortable', 'compact', 'list'];
const SORT_OPTIONS: readonly LibrarySort[] = ['title', 'lastRead', 'added'];

export interface LibraryToolbarProps {
  density: GridDensity;
  onDensityChange: (density: GridDensity) => void;
  sort: LibrarySort;
  onSortChange: (sort: LibrarySort) => void;
}

export function LibraryToolbar({
  density,
  onDensityChange,
  sort,
  onSortChange,
}: LibraryToolbarProps): ReactElement {
  const sortId = useId();

  return (
    <div className={styles.toolbar}>
      <div className={styles.densityGroup} role="group" aria-label={LIBRARY_LABELS.density}>
        {DENSITY_OPTIONS.map((option) => {
          const active = density === option;
          return (
            <button
              key={option}
              type="button"
              className={styles.densityButton}
              aria-pressed={active}
              onClick={() => {
                if (!active) onDensityChange(option);
              }}
            >
              {DENSITY_LABELS[option]}
            </button>
          );
        })}
      </div>

      <div className={styles.sortField}>
        <label htmlFor={sortId} className={styles.sortLabel}>
          {LIBRARY_LABELS.sort}
        </label>
        <select
          id={sortId}
          className={styles.sortSelect}
          value={sort}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'title' || value === 'lastRead' || value === 'added') {
              onSortChange(value);
            }
          }}
        >
          {SORT_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {SORT_LABELS[option]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
