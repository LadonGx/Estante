import { useId, useState } from 'react';
import type { ReactElement } from 'react';
import type { AppSettings } from '@estante/shared';
import { DESKTOP_QUERY, useMediaQuery } from '../../app/use-media-query';
import { DENSITY_LABELS, LIBRARY_LABELS, SORT_LABELS } from '../../constants/labels';
import { IconButton, Sheet } from '../../ui';
import {
  IconDensityComfortable,
  IconDensityCompact,
  IconDensityList,
  IconSliders,
} from './library-icons';
import type { LibrarySort } from './queries';
import styles from './library-toolbar.module.css';

export type GridDensity = AppSettings['gridDensity'];

const DENSITY_OPTIONS: readonly GridDensity[] = ['comfortable', 'compact', 'list'];
const SORT_OPTIONS: readonly LibrarySort[] = ['title', 'lastRead', 'added'];
const DENSITY_ICONS = {
  comfortable: IconDensityComfortable,
  compact: IconDensityCompact,
  list: IconDensityList,
} as const;

export interface LibraryToolbarProps {
  density: GridDensity;
  onDensityChange: (density: GridDensity) => void;
  sort: LibrarySort;
  onSortChange: (sort: LibrarySort) => void;
}

function SortSelect({
  id,
  sort,
  onSortChange,
  labelled = false,
}: Pick<LibraryToolbarProps, 'sort' | 'onSortChange'> & {
  id?: string;
  /** A visible `<label>` already names the select. */
  labelled?: boolean;
}): ReactElement {
  return (
    <select
      id={id}
      className={styles.sortSelect}
      aria-label={labelled ? undefined : LIBRARY_LABELS.sort}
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
  );
}

function DensityControl({
  density,
  onDensityChange,
  withText = false,
}: Pick<LibraryToolbarProps, 'density' | 'onDensityChange'> & {
  withText?: boolean;
}): ReactElement {
  return (
    <div className={styles.densityGroup} role="group" aria-label={LIBRARY_LABELS.density}>
      {DENSITY_OPTIONS.map((option) => {
        const active = density === option;
        const Icon = DENSITY_ICONS[option];
        return (
          <button
            key={option}
            type="button"
            className={styles.densityButton}
            aria-pressed={active}
            aria-label={withText ? undefined : DENSITY_LABELS[option]}
            title={withText ? undefined : DENSITY_LABELS[option]}
            onClick={() => {
              if (!active) onDensityChange(option);
            }}
          >
            <Icon />
            {withText ? <span>{DENSITY_LABELS[option]}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Sort and density: side by side on wide screens, behind one button and a sheet on phones. */
export function LibraryToolbar({
  density,
  onDensityChange,
  sort,
  onSortChange,
}: LibraryToolbarProps): ReactElement {
  const sortId = useId();
  const isWide = useMediaQuery(DESKTOP_QUERY);
  const [optionsOpen, setOptionsOpen] = useState(false);

  if (isWide && optionsOpen) {
    setOptionsOpen(false);
  }

  if (isWide) {
    return (
      <div className={styles.toolbar}>
        <SortSelect sort={sort} onSortChange={onSortChange} />
        <DensityControl density={density} onDensityChange={onDensityChange} />
      </div>
    );
  }

  return (
    <div className={styles.toolbar}>
      <IconButton
        label={LIBRARY_LABELS.viewOptions}
        className={styles.optionsButton}
        aria-haspopup="dialog"
        aria-expanded={optionsOpen}
        onClick={() => setOptionsOpen(true)}
      >
        <IconSliders />
      </IconButton>
      <Sheet
        open={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        title={LIBRARY_LABELS.viewOptions}
      >
        <div className={styles.sheetFields}>
          <div className={styles.sheetField}>
            <label htmlFor={sortId} className={styles.fieldLabel}>
              {LIBRARY_LABELS.sort}
            </label>
            <SortSelect id={sortId} sort={sort} onSortChange={onSortChange} labelled />
          </div>
          <div className={styles.sheetField}>
            <span className={styles.fieldLabel} aria-hidden="true">
              {LIBRARY_LABELS.density}
            </span>
            <DensityControl density={density} onDensityChange={onDensityChange} withText />
          </div>
        </div>
      </Sheet>
    </div>
  );
}
