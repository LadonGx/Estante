import {
  DEFAULT_APP_SETTINGS,
  themeNameSchema,
  type AppSettings,
  withAppSettingsDefaults,
} from '@estante/shared';
import { appSettingsRepo } from './repos/app-settings-repo';
import { readThemeMirror } from './theme-mirror';

/** Feature 02 kept the sidebar preference here; it now lives in `AppSettings.sidebar`. */
export const LEGACY_SIDEBAR_KEY = 'estante:sidebar';

function readLegacySidebar(): boolean {
  try {
    return window.localStorage.getItem(LEGACY_SIDEBAR_KEY) === 'true';
  } catch {
    return false;
  }
}

function removeLegacySidebar(): void {
  try {
    window.localStorage.removeItem(LEGACY_SIDEBAR_KEY);
  } catch {
    // Nothing to clean when storage is unavailable.
  }
}

/**
 * Makes sure the single `AppSettings` row exists. On first run it is built from the feature 02
 * `localStorage` values (invalid or missing values fall back to the defaults) and the legacy
 * sidebar key is removed; `estante:theme` stays as the pre-paint mirror. Idempotent.
 */
export async function initAppSettings(): Promise<void> {
  const existing = await appSettingsRepo.createIfMissing({
    ...DEFAULT_APP_SETTINGS,
    theme: themeNameSchema.parse(readThemeMirror() ?? 'matte'),
    sidebar: readLegacySidebar(),
    gridDensity: 'comfortable',
    showContinueReading: true,
    librarySort: 'title',
  });
  // Feature 05 added `librarySort`: rows created before it have no value, so backfill the default.
  const stored: Partial<AppSettings> = existing;
  if (stored.librarySort === undefined) {
    await appSettingsRepo.update({ ...withAppSettingsDefaults(existing), librarySort: 'title' });
  }
  removeLegacySidebar();
}
