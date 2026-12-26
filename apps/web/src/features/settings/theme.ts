import { useCallback, useEffect, useRef, useState } from 'react';
import { themeNameSchema, type ThemeName } from '@estante/shared';
import { FEEDBACK_LABELS } from '../../constants/labels';
import { initAppSettings } from '../../data/app-settings-init';
import { appSettingsRepo, useAppSettings } from '../../data/repos/app-settings-repo';
import { readThemeMirror, writeThemeMirror } from '../../data/theme-mirror';
import { useToast, type ToastContextValue } from '../../ui';
import {
  isLatestThemeSeq,
  nextThemeSeq,
  quotaErrorDescription,
  SETTINGS_TOAST_KEYS,
} from './settings-feedback';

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

interface ThemeCallbacks {
  onStart?: () => void;
  onRevert?: () => void;
}

/** The theme in the database now: another choice may have been saved since this one was made. */
async function storedTheme(fallback: ThemeName): Promise<ThemeName> {
  try {
    return (await appSettingsRepo.get())?.theme ?? fallback;
  } catch {
    return fallback;
  }
}

function saveThemeSetting(
  next: ThemeName,
  savedTheme: ThemeName,
  toast: ToastContextValue,
  callbacks?: ThemeCallbacks,
): void {
  const seq = nextThemeSeq();
  const mirrorBefore = readThemeMirror();
  applyTheme(next);
  callbacks?.onStart?.();

  void initAppSettings()
    .then(() => appSettingsRepo.update({ theme: next }))
    .then(() => {
      if (!isLatestThemeSeq(seq)) return;
      toast.dismiss(SETTINGS_TOAST_KEYS.theme);
    })
    .catch(async (error: unknown) => {
      const current = await storedTheme(savedTheme);
      if (!isLatestThemeSeq(seq)) return;
      applyTheme(current);
      if (mirrorBefore !== null || readThemeMirror() !== null) {
        writeThemeMirror(current);
      }
      callbacks?.onRevert?.();
      toast.show({
        key: SETTINGS_TOAST_KEYS.theme,
        tone: 'error',
        message: FEEDBACK_LABELS.themeFailed,
        description: quotaErrorDescription(error),
        action: {
          label: FEEDBACK_LABELS.retry,
          onClick: () => {
            saveThemeSetting(next, current, toast, callbacks);
          },
        },
      });
    });
}

export function useTheme(): { theme: ThemeName; setTheme: (theme: ThemeName) => void } {
  const settings = useAppSettings();
  const toast = useToast();
  const stored = settings?.theme;
  const [pending, setPending] = useState<PendingTheme | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const savedTheme: ThemeName = stored ?? readThemeMirror() ?? 'matte';

  // While the first query is pending (or no row exists yet) the localStorage mirror avoids a flash.
  const theme = pending !== null && pending.storedAtChoice === stored ? pending.theme : savedTheme;

  // Keeps the attribute in step with the current theme (first render, other tabs).
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const setTheme = useCallback(
    (next: ThemeName) => {
      saveThemeSetting(next, savedTheme, toast, {
        onStart: () => {
          if (mountedRef.current) {
            setPending({ theme: next, storedAtChoice: stored });
          }
        },
        onRevert: () => {
          if (mountedRef.current) {
            setPending(null);
          }
        },
      });
    },
    [savedTheme, stored, toast],
  );

  return { theme, setTheme };
}
