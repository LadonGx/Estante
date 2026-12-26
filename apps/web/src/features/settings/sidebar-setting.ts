import { useCallback } from 'react';
import { useAppSettings } from '../../data/repos/app-settings-repo';
import { useToast } from '../../ui';
import { saveSidebarSetting } from './settings-feedback';

export interface SidebarSetting {
  sidebar: boolean;
  setSidebar: (value: boolean) => void;
  /** `false` while the first settings query is pending: `sidebar` is not known yet. */
  ready: boolean;
}

export function useSidebarSetting(): SidebarSetting {
  const settings = useAppSettings();
  const toast = useToast();
  // `undefined` = first query pending; `null` = no settings row yet (defaults apply).
  const ready = settings !== undefined;
  const sidebar = settings?.sidebar ?? false;

  const setSidebar = useCallback(
    (value: boolean) => {
      saveSidebarSetting(value, toast);
    },
    [toast],
  );

  return { sidebar, setSidebar, ready };
}
