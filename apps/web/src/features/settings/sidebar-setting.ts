import { initAppSettings } from '../../data/app-settings-init';
import { appSettingsRepo, useAppSettings } from '../../data/repos/app-settings-repo';

export function useSidebarSetting(): { sidebar: boolean; setSidebar: (value: boolean) => void } {
  const settings = useAppSettings();
  // `false` while the first query is pending.
  const sidebar = settings?.sidebar ?? false;

  function setSidebar(value: boolean): void {
    void initAppSettings()
      .then(() => appSettingsRepo.update({ sidebar: value }))
      .catch((error: unknown) => console.error('Could not save the sidebar setting', error));
  }

  return { sidebar, setSidebar };
}
