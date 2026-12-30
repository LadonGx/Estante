import type { AppSettings, LibrarySort } from '@estante/shared';
import { FEEDBACK_LABELS } from '../../constants/labels';
import { initAppSettings } from '../../data/app-settings-init';
import { appSettingsRepo } from '../../data/repos/app-settings-repo';
import type { AppSettingsPatch } from '../../data/repos/app-settings-repo';
import type { ToastContextValue } from '../../ui';

export const SETTINGS_TOAST_KEYS = {
  gridDensity: 'settings:grid-density',
  librarySort: 'settings:library-sort',
  organizeByFileName: 'settings:organize-by-file-name',
  metadataLanguage: 'settings:metadata-language',
  showContinueReading: 'settings:show-continue',
  progressBar: 'settings:progress-bar',
  sidebar: 'settings:sidebar',
  theme: 'settings:theme',
  persistStorage: 'settings:persist-storage',
} as const;

type SettingKey = Exclude<keyof typeof SETTINGS_TOAST_KEYS, 'persistStorage'>;

const seqByKey: Record<SettingKey, number> = {
  gridDensity: 0,
  librarySort: 0,
  organizeByFileName: 0,
  metadataLanguage: 0,
  showContinueReading: 0,
  progressBar: 0,
  sidebar: 0,
  theme: 0,
};

/** Checks `error` and any nested `inner` / `cause` (Dexie wraps DOMExceptions in `inner`). */
export function isQuotaError(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (typeof current === 'object' && current !== null && !seen.has(current)) {
    seen.add(current);
    if ('name' in current && current.name === 'QuotaExceededError') {
      return true;
    }
    if ('inner' in current && current.inner !== undefined) {
      current = current.inner;
      continue;
    }
    if ('cause' in current && current.cause !== undefined) {
      current = current.cause;
      continue;
    }
    break;
  }
  return false;
}

export function quotaErrorDescription(error: unknown): string | undefined {
  return isQuotaError(error) ? FEEDBACK_LABELS.noSpace : undefined;
}

function saveAppSetting(
  settingKey: Exclude<SettingKey, 'theme'>,
  patch: AppSettingsPatch,
  errorMessage: string,
  toast: ToastContextValue,
): void {
  const toastKey = SETTINGS_TOAST_KEYS[settingKey];
  const seq = ++seqByKey[settingKey];

  void initAppSettings()
    .then(() => appSettingsRepo.update(patch))
    .then(() => {
      if (seq !== seqByKey[settingKey]) return;
      toast.dismiss(toastKey);
    })
    .catch((error: unknown) => {
      if (seq !== seqByKey[settingKey]) return;
      toast.show({
        key: toastKey,
        tone: 'error',
        message: errorMessage,
        description: quotaErrorDescription(error),
        action: {
          label: FEEDBACK_LABELS.retry,
          onClick: () => {
            saveAppSetting(settingKey, patch, errorMessage, toast);
          },
        },
      });
    });
}

export function saveGridDensity(
  gridDensity: AppSettings['gridDensity'],
  toast: ToastContextValue,
): void {
  saveAppSetting('gridDensity', { gridDensity }, FEEDBACK_LABELS.densityFailed, toast);
}

export function saveLibrarySort(librarySort: LibrarySort, toast: ToastContextValue): void {
  saveAppSetting('librarySort', { librarySort }, FEEDBACK_LABELS.sortFailed, toast);
}

export function saveOrganizeByFileName(
  organizeByFileName: AppSettings['organizeByFileName'],
  toast: ToastContextValue,
): void {
  saveAppSetting(
    'organizeByFileName',
    { organizeByFileName },
    FEEDBACK_LABELS.organizeByFileNameFailed,
    toast,
  );
}

export function saveMetadataLanguage(
  metadataLanguage: AppSettings['metadataLanguage'],
  toast: ToastContextValue,
): void {
  saveAppSetting(
    'metadataLanguage',
    { metadataLanguage },
    FEEDBACK_LABELS.metadataLanguageFailed,
    toast,
  );
}

export function saveShowContinueReading(
  showContinueReading: boolean,
  toast: ToastContextValue,
): void {
  saveAppSetting(
    'showContinueReading',
    { showContinueReading },
    FEEDBACK_LABELS.showContinueFailed,
    toast,
  );
}

export function saveProgressBar(
  progressBar: AppSettings['progressBar'],
  toast: ToastContextValue,
): void {
  saveAppSetting('progressBar', { progressBar }, FEEDBACK_LABELS.progressBarFailed, toast);
}

export function saveSidebarSetting(sidebar: boolean, toast: ToastContextValue): void {
  saveAppSetting('sidebar', { sidebar }, FEEDBACK_LABELS.sidebarFailed, toast);
}

export function nextThemeSeq(): number {
  seqByKey.theme += 1;
  return seqByKey.theme;
}

export function isLatestThemeSeq(seq: number): boolean {
  return seq === seqByKey.theme;
}
