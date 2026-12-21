import type { ReactElement } from 'react';
import type { AppSettings } from '@estante/shared';
import { DENSITY_LABELS, SETTINGS_SECTION_LABELS } from '../../constants/labels';
import { initAppSettings } from '../../data/app-settings-init';
import { appSettingsRepo, useAppSettings } from '../../data/repos/app-settings-repo';
import type { AppSettingsPatch } from '../../data/repos/app-settings-repo';
import { SegmentedControl } from '../reader/settings-panel/segmented-control';
import type { SegmentedOption } from '../reader/settings-panel/segmented-control';
import styles from './settings-page.module.css';

type GridDensity = AppSettings['gridDensity'];

const DENSITY_OPTIONS: SegmentedOption<GridDensity>[] = (
  ['comfortable', 'compact', 'list'] as const
).map((value) => ({ value, label: DENSITY_LABELS[value] }));

/** Library preferences: "Continuar lendo" and the grid density, both saved in `AppSettings`. */
export function LibrarySection(): ReactElement {
  const settings = useAppSettings();
  // `undefined` = first query pending; `null` = no settings row yet (defaults apply).
  const ready = settings !== undefined;
  const showContinueReading = settings?.showContinueReading ?? true;
  const gridDensity: GridDensity = settings?.gridDensity ?? 'comfortable';

  function update(patch: AppSettingsPatch): void {
    void initAppSettings()
      .then(() => appSettingsRepo.update(patch))
      .catch((error: unknown) => console.error('Could not save library settings', error));
  }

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
            onChange={(event) => update({ showContinueReading: event.target.checked })}
            className={styles.switch}
          />
        </label>

        <div className={styles.densityField}>
          <span className={styles.fieldLabel}>{SETTINGS_SECTION_LABELS.gridDensity}</span>
          <SegmentedControl
            label={SETTINGS_SECTION_LABELS.gridDensity}
            options={DENSITY_OPTIONS}
            value={gridDensity}
            onChange={(value) => update({ gridDensity: value })}
          />
        </div>
      </fieldset>
    </section>
  );
}
