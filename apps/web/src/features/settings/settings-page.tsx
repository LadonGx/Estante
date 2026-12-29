import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import { useLocation } from 'react-router';
import {
  NAV_LABELS,
  PROGRESS_BAR_LABELS,
  SETTINGS_LANGUAGE_LABELS,
  SETTINGS_LABELS,
  SETTINGS_SECTION_LABELS,
  SETTINGS_THEME_LABELS,
} from '../../constants/labels';
import { useAppSettings } from '../../data/repos/app-settings-repo';
import { IconChevronDown, useToast } from '../../ui';
import { ProgressBarPicker } from '../reader/shared/progress-bar-picker';
import {
  saveMetadataLanguage,
  saveOrganizeByFileName,
  saveProgressBar,
  saveShowContinueReading,
} from './settings-feedback';
import { useSidebarSetting } from './sidebar-setting';
import { STORAGE_SECTION_ID, StorageSection } from './storage-section';
import { THEME_NAMES, useTheme } from './theme';
import styles from './settings-page.module.css';

const LANGUAGE_TITLE_ID = 'settings-language-title';
const LANGUAGE_HINT_ID = 'settings-language-hint';
const ORGANIZE_TITLE_ID = 'settings-organize-title';
const ORGANIZE_HINT_ID = 'settings-organize-hint';
const CONTINUE_TITLE_ID = 'settings-continue-title';
const CONTINUE_HINT_ID = 'settings-continue-hint';
const SIDEBAR_TITLE_ID = 'settings-sidebar-title';
const SIDEBAR_HINT_ID = 'settings-sidebar-hint';
const PROGRESS_BAR_TITLE_ID = 'settings-progress-bar-title';
const PROGRESS_BAR_HINT_ID = 'settings-progress-bar-hint';

export function SettingsPage(): ReactElement {
  const location = useLocation();
  const storageTitleRef = useRef<HTMLHeadingElement>(null);
  const [storageReady, setStorageReady] = useState(false);
  const handleStorageReady = useCallback(() => setStorageReady(true), []);
  const { theme, setTheme } = useTheme();
  const { sidebar, setSidebar, ready: sidebarReady } = useSidebarSetting();
  const settings = useAppSettings();
  const ready = settings !== undefined;
  const metadataLanguage = settings?.metadataLanguage ?? 'pt-BR';
  const organizeByFileName = settings?.organizeByFileName ?? true;
  const showContinueReading = settings?.showContinueReading ?? true;
  const progressBar = settings?.progressBar ?? 'bottom';
  const toast = useToast();

  function handleLanguageChange(event: ChangeEvent<HTMLSelectElement>): void {
    const next = event.target.value;
    if (next === 'pt-BR' || next === 'en') {
      saveMetadataLanguage(next, toast);
    }
  }

  // Navigating to #armazenamento (also from inside the app) scrolls to the section and
  // lands keyboard and screen reader focus on its heading. Wait for the storage card and
  // the web fonts so the page has its final height and the scroll target is not clamped.
  useEffect(() => {
    if (location.hash !== `#${STORAGE_SECTION_ID}` || !storageReady) return;

    function scrollToStorage(): void {
      const section = document.getElementById(STORAGE_SECTION_ID);
      if (!section) return;
      const smooth =
        window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches === true;
      section.scrollIntoView?.({
        behavior: smooth ? 'smooth' : 'auto',
        block: 'start',
      });
      storageTitleRef.current?.focus({ preventScroll: true });
    }

    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    if (fonts && typeof fonts.ready?.then === 'function') {
      let cancelled = false;
      void fonts.ready.then(() => {
        if (!cancelled) scrollToStorage();
      });
      return () => {
        cancelled = true;
      };
    }
    scrollToStorage();
    return undefined;
  }, [location.hash, location.key, storageReady]);

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>{NAV_LABELS.settings}</h1>

      <section className={styles.section} aria-labelledby="settings-metadata-heading">
        <h2 id="settings-metadata-heading" className={styles.sectionTitle}>
          {SETTINGS_SECTION_LABELS.metadata}
        </h2>

        <div className={styles.card}>
          <div className={`${styles.row} ${styles.languageRow}`}>
            <div className={styles.rowText}>
              <span id={LANGUAGE_TITLE_ID} className={styles.rowTitle}>
                {SETTINGS_LABELS.language}
              </span>
              <span id={LANGUAGE_HINT_ID} className={styles.hint}>
                {SETTINGS_LABELS.languageHint}
              </span>
            </div>
            <span className={styles.selectWrap}>
              <select
                aria-labelledby={LANGUAGE_TITLE_ID}
                aria-describedby={LANGUAGE_HINT_ID}
                value={metadataLanguage}
                disabled={!ready}
                onChange={handleLanguageChange}
                className={styles.select}
              >
                <option value="pt-BR">{SETTINGS_LANGUAGE_LABELS['pt-BR']}</option>
                <option value="en">{SETTINGS_LANGUAGE_LABELS.en}</option>
              </select>
              <IconChevronDown size={18} className={styles.selectChevron} aria-hidden="true" />
            </span>
          </div>

          <label className={`${styles.row} ${styles.toggleRow}`}>
            <span className={styles.rowText}>
              <span id={ORGANIZE_TITLE_ID} className={styles.rowTitle}>
                {SETTINGS_LABELS.organizeByFileName}
              </span>
              <span id={ORGANIZE_HINT_ID} className={styles.hint}>
                {SETTINGS_LABELS.organizeByFileNameHint}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-labelledby={ORGANIZE_TITLE_ID}
              aria-describedby={ORGANIZE_HINT_ID}
              checked={organizeByFileName}
              disabled={!ready}
              onChange={(event) => saveOrganizeByFileName(event.target.checked, toast)}
              className={styles.switch}
            />
          </label>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="settings-appearance-heading">
        <h2 id="settings-appearance-heading" className={styles.sectionTitle}>
          {SETTINGS_SECTION_LABELS.appearance}
        </h2>

        <div className={styles.card}>
          <fieldset className={styles.themeRow}>
            <legend className="visually-hidden">{SETTINGS_LABELS.theme}</legend>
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
                  <span>{SETTINGS_THEME_LABELS[name]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <label className={`${styles.row} ${styles.toggleRow}`}>
            <span className={styles.rowText}>
              <span id={CONTINUE_TITLE_ID} className={styles.rowTitle}>
                {SETTINGS_SECTION_LABELS.showContinueReading}
              </span>
              <span id={CONTINUE_HINT_ID} className={styles.hint}>
                {SETTINGS_LABELS.showContinueReadingHint}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-labelledby={CONTINUE_TITLE_ID}
              aria-describedby={CONTINUE_HINT_ID}
              checked={showContinueReading}
              disabled={!ready}
              onChange={(event) => saveShowContinueReading(event.target.checked, toast)}
              className={styles.switch}
            />
          </label>

          <label className={`${styles.row} ${styles.toggleRow}`}>
            <span className={styles.rowText}>
              <span id={SIDEBAR_TITLE_ID} className={styles.rowTitle}>
                {SETTINGS_LABELS.sidebarToggle}
              </span>
              <span id={SIDEBAR_HINT_ID} className={styles.hint}>
                {SETTINGS_LABELS.sidebarHint}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-labelledby={SIDEBAR_TITLE_ID}
              aria-describedby={SIDEBAR_HINT_ID}
              checked={sidebar}
              disabled={!sidebarReady}
              onChange={(event) => setSidebar(event.target.checked)}
              className={styles.switch}
            />
          </label>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="settings-reader-heading">
        <h2 id="settings-reader-heading" className={styles.sectionTitle}>
          {SETTINGS_SECTION_LABELS.reader}
        </h2>

        <div className={styles.card}>
          <div className={`${styles.row} ${styles.progressBarRow}`}>
            <div className={styles.rowText}>
              <span id={PROGRESS_BAR_TITLE_ID} className={styles.rowTitle}>
                {PROGRESS_BAR_LABELS.title}
              </span>
              <span id={PROGRESS_BAR_HINT_ID} className={styles.hint}>
                {PROGRESS_BAR_LABELS.appHint}
              </span>
            </div>
            <ProgressBarPicker
              labelledBy={PROGRESS_BAR_TITLE_ID}
              describedBy={PROGRESS_BAR_HINT_ID}
              value={progressBar}
              disabled={!ready}
              onChange={(position) => saveProgressBar(position, toast)}
              className={styles.progressBarPicker}
            />
          </div>
        </div>
      </section>

      <StorageSection titleRef={storageTitleRef} onReady={handleStorageReady} />
    </div>
  );
}
