import { initAppSettings } from '../../data/app-settings-init';
import { appSettingsRepo, useAppSettings } from '../../data/repos/app-settings-repo';

export interface SidebarSetting {
  sidebar: boolean;
  setSidebar: (value: boolean) => void;
  /** `false` while the first settings query is pending: `sidebar` is not known yet. */
  ready: boolean;
}

export function useSidebarSetting(): SidebarSetting {
  const settings = useAppSettings();
  // `undefined` = first query pending; `null` = no settings row yet (defaults apply).
  const ready = settings !== undefined;
  const sidebar = settings?.sidebar ?? false;

  function setSidebar(value: boolean): void {
    void initAppSettings()
      .then(() => appSettingsRepo.update({ sidebar: value }))
      .catch((error: unknown) => console.error('Could not save the sidebar setting', error));
  }

  return { sidebar, setSidebar, ready };
}
