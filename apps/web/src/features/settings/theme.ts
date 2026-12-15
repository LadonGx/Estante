import { useEffect, useSyncExternalStore } from 'react';
import { createStoredSetting } from './stored-setting';

export const THEME_NAMES = ['matte', 'oled', 'light'] as const;
export type ThemeName = (typeof THEME_NAMES)[number];

export const THEME_STORAGE_KEY = 'estante:theme';

export function isThemeName(value: unknown): value is ThemeName {
  return typeof value === 'string' && (THEME_NAMES as readonly string[]).includes(value);
}

const themeSetting = createStoredSetting<ThemeName>({
  key: THEME_STORAGE_KEY,
  defaultValue: 'matte',
  parse: (raw) => (isThemeName(raw) ? raw : undefined),
  serialize: (value) => value,
});

function applyTheme(theme: ThemeName): void {
  document.documentElement.dataset.theme = theme;
}

function setTheme(theme: ThemeName): void {
  themeSetting.set(theme);
  applyTheme(theme);
}

export function useTheme(): { theme: ThemeName; setTheme: (theme: ThemeName) => void } {
  const theme = useSyncExternalStore(themeSetting.subscribe, themeSetting.get);

  // Keeps the attribute in step with the stored value (first render, other tabs).
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  return { theme, setTheme };
}
