import type { ReactElement } from 'react';
import type { AppSettings } from '@estante/shared';
import { DENSITY_LABELS, SETTINGS_SECTION_LABELS } from '../../constants/labels';
import { useAppSettings } from '../../data/repos/app-settings-repo';
import { useToast } from '../../ui';
import { SegmentedControl } from '../reader/settings-panel/segmented-control';
import type { SegmentedOption } from '../reader/settings-panel/segmented-control';
import { saveGridDensity, saveShowContinueReading } from './settings-feedback';
import styles from './settings-page.module.css';

type GridDensity = AppSettings['gridDensity'];

const DENSITY_OPTIONS: SegmentedOption<GridDensity>[] = (
  ['comfortable', 'compact', 'list'] as const
).map((value) => ({ value, label: DENSITY_LABELS[value] }));

/** Library preferences: "Continuar lendo" and the grid density, both saved in `AppSettings`. */
export function LibrarySection(): ReactElement {
  const settings = useAppSettings();
  const toast = useToast();
  // `undefined` = first query pending; `null` = no settings row yet (defaults apply).
  const ready = settings !== undefined;
  const showContinueReading = settings?.showContinueReading ?? true;
  const gridDensity: GridDensity = settings?.gridDensity ?? 'comfortable';

  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>{SETTINGS_SECTION_LABELS.library}</h2>

      <fieldset className={styles.controls} disabled={!ready}>
        <label className={styles.toggle}>
          <span className={styles.toggleLabel}>{SETTINGS_SECTION_LABELS.showContinueReading}</span>
          <input
            type="checkbox"
            role="switch"
            checked={showContinueReading}
            onChange={(event) => saveShowContinueReading(event.target.checked, toast)}
            className={styles.switch}
          />
        </label>

        <div className={styles.densityField}>
          <span className={styles.fieldLabel}>{SETTINGS_SECTION_LABELS.gridDensity}</span>
          <SegmentedControl
            label={SETTINGS_SECTION_LABELS.gridDensity}
            options={DENSITY_OPTIONS}
            value={gridDensity}
            onChange={(value) => saveGridDensity(value, toast)}
          />
        </div>
      </fieldset>
    </section>
  );
}
