import { useEffect, useState } from 'react';
import { themeNameSchema, type ThemeName } from '@estante/shared';
import { initAppSettings } from '../../data/app-settings-init';
import { appSettingsRepo, useAppSettings } from '../../data/repos/app-settings-repo';
import { readThemeMirror } from '../../data/theme-mirror';

export type { ThemeName };

export const THEME_NAMES = themeNameSchema.options;

export function isThemeName(value: unknown): value is ThemeName {
  return themeNameSchema.safeParse(value).success;
}

function applyTheme(theme: ThemeName): void {
  document.documentElement.dataset.theme = theme;
}

/** A choice not yet visible in Dexie; ignored as soon as the stored theme changes. */
interface PendingTheme {
  theme: ThemeName;
  storedAtChoice: ThemeName | undefined;
}

export function useTheme(): { theme: ThemeName; setTheme: (theme: ThemeName) => void } {
  const settings = useAppSettings();
  const stored = settings?.theme;
  const [pending, setPending] = useState<PendingTheme | null>(null);

  // While the first query is pending (or no row exists yet) the localStorage mirror avoids a flash.
  const theme =
    pending !== null && pending.storedAtChoice === stored
      ? pending.theme
      : (stored ?? readThemeMirror() ?? 'matte');

  // Keeps the attribute in step with the current theme (first render, other tabs).
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  function setTheme(next: ThemeName): void {
    applyTheme(next);
    setPending({ theme: next, storedAtChoice: stored });
    void initAppSettings()
      .then(() => appSettingsRepo.update({ theme: next }))
      .catch((error: unknown) => console.error('Could not save the theme', error));
  }

  return { theme, setTheme };
}
