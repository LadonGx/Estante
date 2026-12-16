import type { ReactElement } from 'react';
import { NAV_LABELS, SETTINGS_LABELS, THEME_LABELS } from '../../constants/labels';
import { useSidebarSetting } from './sidebar-setting';
import { THEME_NAMES, useTheme } from './theme';
import styles from './settings-page.module.css';

export function SettingsPage(): ReactElement {
  const { theme, setTheme } = useTheme();
  const { sidebar, setSidebar } = useSidebarSetting();

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{NAV_LABELS.settings}</h1>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>{SETTINGS_LABELS.theme}</legend>
        <div className={styles.options}>
          {THEME_NAMES.map((name) => (
            <label key={name} className={styles.option}>
              <input
                type="radio"
                name="theme"
                value={name}
                checked={theme === name}
                onChange={() => setTheme(name)}
                className={styles.radio}
              />
              <span data-theme={name} className={styles.swatch} aria-hidden="true" />
              <span>{THEME_LABELS[name]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className={styles.group}>
        <label className={styles.toggle}>
          <span className={styles.toggleText}>
            <span className={styles.toggleLabel}>{SETTINGS_LABELS.sidebar}</span>
            <span className={styles.hint}>{SETTINGS_LABELS.sidebarHint}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={sidebar}
            onChange={(event) => setSidebar(event.target.checked)}
            className={styles.switch}
          />
        </label>
      </div>
    </section>
  );
}
