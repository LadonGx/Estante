import { themeNameSchema, type ThemeName } from '@estante/shared';

/**
 * `localStorage` mirror of `AppSettings.theme`. Non-sensitive; read by the pre-paint script in
 * `index.html` (and by `useTheme` while the first Dexie read is pending) to avoid a theme flash.
 */
export const THEME_MIRROR_KEY = 'estante:theme';

export function readThemeMirror(): ThemeName | null {
  try {
    const parsed = themeNameSchema.safeParse(window.localStorage.getItem(THEME_MIRROR_KEY));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeThemeMirror(theme: ThemeName): void {
  try {
    window.localStorage.setItem(THEME_MIRROR_KEY, theme);
  } catch {
    // Storage may be disabled or full: the mirror is only an optimization.
  }
}
