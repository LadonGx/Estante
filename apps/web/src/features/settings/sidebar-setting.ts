import { useSyncExternalStore } from 'react';
import { createStoredSetting } from './stored-setting';

export const SIDEBAR_STORAGE_KEY = 'estante:sidebar';

const sidebarSetting = createStoredSetting<boolean>({
  key: SIDEBAR_STORAGE_KEY,
  defaultValue: false,
  parse: (raw) => (raw === 'true' ? true : raw === 'false' ? false : undefined),
  serialize: (value) => String(value),
});

export function useSidebarSetting(): { sidebar: boolean; setSidebar: (value: boolean) => void } {
  const sidebar = useSyncExternalStore(sidebarSetting.subscribe, sidebarSetting.get);
  return { sidebar, setSidebar: sidebarSetting.set };
}
